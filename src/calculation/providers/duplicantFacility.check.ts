// Duplicant facility CalculationProvider regression:
// node --import tsx src/calculation/providers/duplicantFacility.check.ts
import { flowDisplayValue } from '../../data/database';
import {
  duplicantFacilityByProcessId,
  duplicantFacilityPorts,
  processes,
} from '../../data/processes';
import { facilityUseMaterialId } from '../../data/virtualResources';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  duplicantFacilityCalculationProvider,
  normalizeDuplicantFacilityProviderConfig,
} from './duplicantFacility';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

const catalog = processes
  .filter((process) => process.calculation.providerId === 'duplicant-facility')
  .sort((left, right) => left.id.localeCompare(right.id));
check('目录中的 19 个复制人设施全部进入专项检查', catalog.length === 19, catalog.map((process) => process.id));
check('15 个按人服务设施与 1 个独立除污人次设施边界完整',
  catalog.filter((process) => duplicantFacilityByProcessId.has(process.id )).length === 18
  && catalog.filter((process) => !duplicantFacilityByProcessId.has(process.id)).length === 1);

let evaluatedScenarios = 0;
let actualPorts = 0;
let formulaSolverPorts = 0;
let directSolverPorts = 0;
let serviceSolverPorts = 0;
let playerFormulaPorts = 0;
const parityFailures: string[] = [];
const scenarioIds = new Map<string, readonly string[]>();

for (const facilityProcess of catalog) {
  const identity = processIdentity(facilityProcess);
  const raw = catalogProviderConfig(facilityProcess);
  const normalized = normalizeDuplicantFacilityProviderConfig(raw);
  if (normalized.processId !== facilityProcess.id
    || !Object.isFrozen(normalized)
    || !Object.isFrozen(normalized.facility)) {
    parityFailures.push(`${facilityProcess.id}/normalize`);
  }
  const scenarios = duplicantFacilityCalculationProvider.scenarios(identity, raw);
  scenarioIds.set(facilityProcess.id, scenarios.map((item) => item.scenarioId));
  if (scenarios.length === 0) parityFailures.push(`${facilityProcess.id}/no-scenarios`);
  for (const declared of scenarios) {
    const config = duplicantFacilityCalculationProvider.normalize(declared.config);
    const bundle = duplicantFacilityCalculationProvider.evaluate({
      identity,
      config,
      gameDataVersion: 'builtin',
      activeRecipeIds: [facilityProcess.id],
    });
    const def = duplicantFacilityByProcessId.get(facilityProcess.id);
    const expected = def
      ? duplicantFacilityPorts(facilityProcess.id, config.facility)
      : { inputs: facilityProcess.inputs, outputs: facilityProcess.outputs };
    const expectedRows = [
      ...expected.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
      ...expected.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
    ];
    let parity = bundle.visiblePorts.length === expectedRows.length
      && bundle.recipes.length === 1
      && bundle.recipes[0]?.ports.length === expectedRows.length
      && new Set(bundle.visiblePorts.map((port) => port.portKey)).size === bundle.visiblePorts.length;
    for (const row of expectedRows) {
      const explained = bundle.visiblePorts.find((port) => port.direction === row.direction
        && port.materialId === row.port.materialId
        && Number(port.portKey.split('/').at(-1)) === row.index);
      if (!explained
        || explained.solverCoefficient.exact.kind !== 'quantity'
        || explained.playerValue.display.kind !== 'quantity') {
        parity = false;
        continue;
      }
      parity = parity
        && near(explained.solverCoefficient.exact.value, row.port.rate)
        && near(explained.playerValue.display.value, flowDisplayValue(row.port.materialId, row.port.rate))
        && explained.display.unitId?.includes(encodeURIComponent(facilityProcess.unitLabel || '单位过程')) === true;
      const solverEvidence = bundle.evidence.evidence(explained.solverCoefficient.evidenceKey);
      const playerEvidence = bundle.evidence.evidence(explained.playerValue.evidenceKey);
      const useMaterialId = facilityUseMaterialId(facilityProcess.id, config.facility.spaceRacerTurbo);
      const isUseInput = row.direction === 'input' && row.port.materialId === useMaterialId;
      if (isUseInput) {
        serviceSolverPorts += 1;
        parity = parity && solverEvidence.kind === 'direct'
          && solverEvidence.sourceKind === 'model-rule'
          && solverEvidence.coverage.level === 'full'
          && solverEvidence.coverage.mode === 'native';
      } else if (def?.kind === 'hotTub' && row.direction === 'input' && row.port.materialId === 'BleachStone') {
        formulaSolverPorts += 1;
        parity = parity && solverEvidence.kind === 'formula'
          && solverEvidence.coverage.level === 'full'
          && solverEvidence.coverage.mode === 'native';
      } else {
        directSolverPorts += 1;
        parity = parity && solverEvidence.kind === 'direct'
          && solverEvidence.sourceKind === 'game-data'
          && solverEvidence.coverage.level === 'full'
          && solverEvidence.coverage.mode === 'native';
      }
      playerFormulaPorts += 1;
      parity = parity && playerEvidence.kind === 'formula'
        && playerEvidence.coverage.level === 'full'
        && playerEvidence.coverage.mode === 'native';
    }
    parity = parity && bundle.evidence.allEvidence().every((evidence) => evidence.kind !== 'unexplained');
    if (!parity) parityFailures.push(`${facilityProcess.id}/${declared.scenarioId}`);
    evaluatedScenarios += 1;
    actualPorts += expectedRows.length;
  }
}

check('所有声明场景逐端口与每人次 duplicantFacilityPorts 完全一致', parityFailures.length === 0, parityFailures);
check('复制人设施覆盖模型频率、手动小数人次与明亮工作区场景',
  (scenarioIds.get('b:WashSink#0') ?? []).includes('manual-fractional')
  && (scenarioIds.get('b:SodaFountain#0') ?? []).includes('lit')
  && (scenarioIds.get('b:HotTub#0') ?? []).includes('shared-four')
  && (scenarioIds.get('b:HotTub#0') ?? []).includes('manual-shared-four'),
  Object.fromEntries(scenarioIds));
check('热水浴缸运行耗材保持原生公式', formulaSolverPorts > 0, formulaSolverPorts);
check('固定单次账本保持 game-data direct', directSolverPorts > 2, directSolverPorts);
check('所有厕所、卫生与娱乐设施在每个场景都公开一次不可互换的使用事件输入',
  serviceSolverPorts > 0
  && catalog.filter((process) => facilityUseMaterialId(process.id) != null).every((process) => (
    duplicantFacilityCalculationProvider
      .scenarios(processIdentity(process), catalogProviderConfig(process))
      .every((declared) => {
        const bundle = duplicantFacilityCalculationProvider.evaluate({
          identity: processIdentity(process),
          config: duplicantFacilityCalculationProvider.normalize(declared.config),
          gameDataVersion: 'builtin',
          activeRecipeIds: [process.id],
        });
        const materialId = facilityUseMaterialId(process.id, declared.config.facility.spaceRacerTurbo);
        return bundle.visiblePorts.some((port) => (
          port.direction === 'input'
          && port.materialId === materialId
          && port.playerValue.display.kind === 'quantity'
          && near(port.playerValue.display.value, 1)
        ));
      })
  )), serviceSolverPorts);
check('设施使用输入被 Provider capability 公开给普通物质去向扫描',
  catalog.filter((process) => facilityUseMaterialId(process.id) != null).every((process) => {
    const materialId = facilityUseMaterialId(process.id);
    return (duplicantFacilityCalculationProvider
      .capabilities?.(processIdentity(process), catalogProviderConfig(process)) ?? [])
      .some((capability) => capability.expose.some((port) => (
        port.direction === 'input' && port.materialId === materialId
      )));
  }));
check('每条玩家边值都有 full/native 单位投影公式', playerFormulaPorts === actualPorts, {
  playerFormulaPorts,
  actualPorts,
});

function bundleFor(processId: string, scenarioId: string) {
  const facilityProcess = catalog.find((process) => process.id === processId);
  if (!facilityProcess) throw new Error(`Missing facility process ${processId}`);
  const declared = duplicantFacilityCalculationProvider
    .scenarios(processIdentity(facilityProcess), catalogProviderConfig(facilityProcess))
    .find((item) => item.scenarioId === scenarioId);
  if (!declared) throw new Error(`Missing facility scenario ${processId}/${scenarioId}`);
  return duplicantFacilityCalculationProvider.evaluate({
    identity: processIdentity(facilityProcess),
    config: duplicantFacilityCalculationProvider.normalize(declared.config),
    gameDataVersion: 'builtin',
    activeRecipeIds: [facilityProcess.id],
  });
}

const manualWash = bundleFor('b:WashSink#0', 'manual-fractional');
const manualWashDocument = manualWash.visiblePorts[0]
  ? manualWash.evidence.projectFormula(manualWash.visiblePorts[0].playerValue.evidenceKey)
  : undefined;
check('普通设施凭证只表达固定每人次账本，不混入人物使用频率', !!manualWashDocument
  && manualWashDocument.facts.some((item) => item.label.includes('固定输入量'))
  && manualWashDocument.facts.every((item) => !item.label.includes('当前每周期使用人次'))
  && manualWashDocument.result.kind === 'quantity'
  && manualWashDocument.result.unit.symbol === 'kg/人次',
manualWashDocument);

const hotTub = bundleFor('b:HotTub#0', 'manual-shared-four');
const hotTubPort = hotTub.visiblePorts.find((port) => port.materialId === 'BleachStone');
const hotTubDocument = hotTubPort
  ? hotTub.evidence.projectFormula(hotTubPort.playerValue.evidenceKey)
  : undefined;
check('热水浴缸公式完整列出运行消耗、使用时长、光照速度与同时人数，但不混入人物频率', !!hotTubDocument
  && hotTubDocument.facts.some((item) => item.label.includes('运行期间的漂白石消耗速率'))
  && hotTubDocument.facts.some((item) => item.label.includes('每次使用的基础运行时长'))
  && hotTubDocument.facts.some((item) => item.label.includes('明亮工作区使用速度加成'))
  && hotTubDocument.facts.some((item) => item.label.includes('平均同时使用人数'))
  && hotTubDocument.facts.every((item) => !item.label.includes('当前每周期使用人次')),
hotTubDocument);
check('设施公式文档不暴露代码字段名', [manualWashDocument, hotTubDocument].every((document) => !!document
  && !document.title.includes('duplicant-facility.')
  && document.facts.every((item) => !item.label.includes('duplicant-facility.') && !item.label.includes('data.'))));
check('Provider manifest 与零债务运行结果一致',
  duplicantFacilityCalculationProvider.manifest.maturity === 'native'
  && duplicantFacilityCalculationProvider.manifest.evidencePolicy.mode === 'native-only'
  && hotTub.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));

console.log('\n复制人设施 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: catalog.length,
  scenarios: evaluatedScenarios,
  actualPorts,
  nativeFormulaSolverPorts: formulaSolverPorts,
  nativeDirectSolverPorts: directSolverPorts,
  nativeServiceSolverPorts: serviceSolverPorts,
  playerFormulaPorts,
  explicitUnexplainedPorts: 0,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n复制人设施 Provider 专项检查全部通过 ✅');
