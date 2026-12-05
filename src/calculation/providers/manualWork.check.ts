// Unified manual-work Provider regression:
// node --import tsx src/calculation/providers/manualWork.check.ts
import { automaticBatchDurationFactor, automaticBatchSupportOf } from '../../data/automaticBatchSupport';
import { flowDisplayValue } from '../../data/database';
import {
  effectiveManualRecipePorts,
  isManualWorkProcess,
} from '../../data/manualFabricatorModel';
import { processes, type ProcPort, type Process } from '../../data/processes';
import type { NativeCalculationEvidence, ProcessCalculationBundle } from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  manualWorkCalculationProvider,
  normalizeManualWorkProviderConfig,
  type ManualWorkCalculationProviderConfig,
} from './manualWork';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function rows(process: Process, config: ManualWorkCalculationProviderConfig) {
  const effective = effectiveManualRecipePorts(process, config.manualWork);
  return [
    ...effective.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...effective.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
}

function portKey(direction: 'input' | 'output', port: ProcPort, index: number): string {
  return `${direction}/${port.materialId}/${index}`;
}

type ParityResult = Readonly<{
  ok: boolean;
  ports: number;
  formulaPorts: number;
  fixedPorts: number;
  playerFormulaPorts: number;
  unexplained: number;
}>;

function assertParity(
  process: Process,
  config: ManualWorkCalculationProviderConfig,
  bundle: ProcessCalculationBundle,
): ParityResult {
  const expected = rows(process, config);
  const actual = new Map(bundle.visiblePorts.map((port) => {
    const parts = port.portKey.split('/');
    const index = Number(parts.at(-1));
    return [portKey(port.direction, { materialId: port.materialId, rate: 0 }, index), port] as const;
  }));
  let ok = expected.length === actual.size
    && bundle.recipes.length === 1
    && bundle.recipes[0]?.ports.length === expected.length
    && new Set(bundle.visiblePorts.map((port) => port.portKey)).size === bundle.visiblePorts.length;
  let formulaPorts = 0;
  let fixedPorts = 0;
  let playerFormulaPorts = 0;
  let unexplained = 0;

  for (const row of expected) {
    const port = actual.get(portKey(row.direction, row.port, row.index));
    if (!port || port.solverCoefficient.exact.kind !== 'quantity' || port.playerValue.display.kind !== 'quantity') {
      ok = false;
      continue;
    }
    ok = ok
      && near(port.solverCoefficient.exact.value, row.port.rate)
      && near(port.playerValue.display.value, flowDisplayValue(row.port.materialId, row.port.rate))
      && port.display.unitId?.includes(encodeURIComponent(process.unitLabel || '单位过程')) === true
      && JSON.stringify(port.itemMaterial ?? null) === JSON.stringify(row.port.itemMaterial ?? null);

    const solverEvidence = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    const playerEvidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
    if (solverEvidence.kind === 'unexplained') unexplained += 1;
    if (playerEvidence.kind === 'unexplained') unexplained += 1;
    if (isManualWorkProcess(process)
      || (row.port.rateBasis !== 'active' && automaticBatchDurationFactor(process, config.manualWork) !== 1)) {
      formulaPorts += 1;
      ok = ok && solverEvidence.kind === 'formula'
        && solverEvidence.coverage.level === 'full'
        && solverEvidence.coverage.mode === 'native';
    } else {
      fixedPorts += 1;
      ok = ok && solverEvidence.kind === 'direct'
        && solverEvidence.sourceKind === 'game-data'
        && solverEvidence.coverage.level === 'full'
        && solverEvidence.coverage.mode === 'native';
    }
    playerFormulaPorts += 1;
    ok = ok && playerEvidence.kind === 'formula'
      && playerEvidence.coverage.level === 'full'
      && playerEvidence.coverage.mode === 'native';

    if (row.direction === 'output' && row.port.temperatureC != null) {
      const temperatureEvidence = port.temperature
        ? bundle.evidence.evidence(port.temperature.evidenceKey)
        : undefined;
      ok = ok && port.temperature?.exact.kind === 'quantity'
        && near(port.temperature.exact.value, row.port.temperatureC)
        && temperatureEvidence?.kind === 'direct';
    }
  }
  ok = ok && bundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained');
  return Object.freeze({ ok, ports: expected.length, formulaPorts, fixedPorts, playerFormulaPorts, unexplained });
}

const catalog = processes
  .filter((process) => process.calculation.providerId === 'manual-work')
  .sort((left, right) => left.id.localeCompare(right.id));
const applicable = catalog.filter(isManualWorkProcess);
const fixed = catalog.filter((process) => !isManualWorkProcess(process));

check('目录中的 513 个 manual-work 过程全部进入专项检查', catalog.length === 513, catalog.length);
check('人工公式与固定自动配方的边界保持为 500 / 13', applicable.length === 500 && fixed.length === 13, {
  applicable: applicable.length,
  fixed: fixed.length,
});

let scenarios = 0;
let ports = 0;
let formulaPorts = 0;
let fixedPorts = 0;
let playerFormulaPorts = 0;
let unexplained = 0;
const parityFailures: string[] = [];
const scenarioCounts = new Map<string, number>();

for (const process of catalog) {
  const identity = processIdentity(process);
  const raw = catalogProviderConfig(process);
  const normalized = normalizeManualWorkProviderConfig(raw);
  if (normalized.processId !== process.id
    || !Object.isFrozen(normalized)
    || !Object.isFrozen(normalized.manualWork)) {
    parityFailures.push(`${process.id}/normalize`);
  }
  const declared = manualWorkCalculationProvider.scenarios(identity, raw);
  scenarioCounts.set(process.id, declared.length);
  if (declared.length === 0) parityFailures.push(`${process.id}/no-scenarios`);
  for (const declaredScenario of declared) {
    const config = manualWorkCalculationProvider.normalize(declaredScenario.config);
    const bundle = manualWorkCalculationProvider.evaluate({
      identity,
      config,
      gameDataVersion: 'builtin',
      activeRecipeIds: declaredScenario.activeRecipeIds ?? [process.id],
      ...(declaredScenario.graphContext ? { graphContext: declaredScenario.graphContext } : {}),
    });
    const result = assertParity(process, config, bundle);
    if (!result.ok) parityFailures.push(`${process.id}/${declaredScenario.scenarioId}`);
    scenarios += 1;
    ports += result.ports;
    formulaPorts += result.formulaPorts;
    fixedPorts += result.fixedPorts;
    playerFormulaPorts += result.playerFormulaPorts;
    unexplained += result.unexplained;
  }
}

check('所有声明场景逐端口与 effectiveManualRecipePorts 完全一致', parityFailures.length === 0, parityFailures.slice(0, 30));
check('每个人工过程至少覆盖当前、熟练明亮、最低速度三个互异场景', applicable.every((process) => (scenarioCounts.get(process.id) ?? 0) >= 3), {
  minimum: Math.min(...applicable.map((process) => scenarioCounts.get(process.id) ?? 0)),
});
check('仅 12 个确认的自动配方声明支援场景，其他自动配方保留固定事实场景',
  fixed.filter(process => automaticBatchSupportOf(process)).length === 12
  && fixed.every(process => scenarioCounts.get(process.id) === (automaticBatchSupportOf(process) ? 2 : 1)));
check('所有实际人工端口均为 full/native 公式证据', formulaPorts > 0 && unexplained === 0, {
  formulaPorts,
  unexplained,
});
check('固定自动配方端口保持 game-data direct，没有伪造人工推导', fixedPorts > 0 && unexplained === 0, {
  fixedPorts,
  unexplained,
});
check('每个端口的玩家展示值均有可重放单位换算公式', playerFormulaPorts === ports, {
  playerFormulaPorts,
  ports,
});

const sampleCases = [
  ['cr:RockCrusher_I_IronOre_O_Iron_Sand', { attributeLevel: 10, lit: true, inLaboratory: false }],
  ['cr:GourmetCookingStation_I_GrilledPrickleFruit_SpiceNut_O_Salsa', { attributeLevel: 10, lit: true, inLaboratory: false }],
  ['cr:Smoker_I_DinosaurMeat_WoodLog_O_SmokedDinosaurMeat', { attributeLevel: 20, lit: true, inLaboratory: false }],
  ['cr:MetalRefinery_I_Iron_O_Steel', { attributeLevel: 10, lit: true, inLaboratory: false }],
  ['b:ResearchCenter#0', { attributeLevel: 10, lit: true, inLaboratory: true }],
] as const;
const documents = sampleCases.flatMap(([processId, manualWork]) => {
  const process = catalog.find((candidate) => candidate.id === processId);
  if (!process) return [];
  const config = normalizeManualWorkProviderConfig({ processId, manualWork });
  const bundle = manualWorkCalculationProvider.evaluate({
    identity: processIdentity(process),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
  return bundle.visiblePorts.flatMap((port) => {
    const evidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
    return evidence.kind === 'formula'
      ? [bundle.evidence.projectFormula(evidence.key)]
      : [];
  }).filter((document): document is NonNullable<typeof document> => !!document);
});

check('普通、活跃端口、熏炉清空停机、金属精炼器瓶颈与研究设施都能生成完整公式文档', documents.length > 0
  && documents.every((document) => document.steps.length > 0 && document.facts.length > 0), documents.length);
check('玩家文档事实标签不暴露代码字段名', documents.every((document) => (
  !document.title.includes('manual-work.')
  && document.facts.every((item) => !item.label.includes('manual-work.') && !item.label.includes('data.'))
)));

const evidenceKinds = new Map<string, number>();
for (const process of catalog.slice(0, 1)) {
  const config = normalizeManualWorkProviderConfig(catalogProviderConfig(process));
  const bundle = manualWorkCalculationProvider.evaluate({
    identity: processIdentity(process),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
  for (const evidence of bundle.evidence.allEvidence() as readonly NativeCalculationEvidence[]) {
    evidenceKinds.set(evidence.kind, (evidenceKinds.get(evidence.kind) ?? 0) + 1);
  }
}
check('Provider manifest 宣告 native-only 且运行结果没有迁移债务',
  manualWorkCalculationProvider.manifest.maturity === 'native'
  && manualWorkCalculationProvider.manifest.evidencePolicy.mode === 'native-only'
  && unexplained === 0,
  Object.fromEntries(evidenceKinds));

console.log('\n人工工作 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: catalog.length,
  formulaProcesses: applicable.length,
  fixedAutomaticProcesses: fixed.length,
  scenarios,
  ports,
  nativeFormulaSolverPorts: formulaPorts,
  nativeDirectSolverPorts: fixedPorts,
  playerFormulaPorts,
  explicitUnexplainedPorts: unexplained,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n人工工作 Provider 专项检查全部通过 ✅');
