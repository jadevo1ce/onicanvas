// Bionic CalculationProvider regression:
// node --import tsx src/calculation/providers/bionic.check.ts
import { flowDisplayValue } from '../../data/database';
import {
  BIONIC_BATTERIES,
  BIONIC_LUBRICANTS,
  BIONIC_MICROCHIP_PRODUCTION_SECONDS,
  BIONIC_POWER_SETTINGS,
  DEFAULT_BIONIC_CONFIG,
  DUPLICANT_FACILITIES,
  bionicPorts,
  processes,
} from '../../data/processes';
import { MINION_MEDICINES } from '../../data/minionServicesModel';
import { MOSQUITO_BITE_ID, facilityUseMaterialId } from '../../data/virtualResources';
import type { BionicConfig } from '../../types';
import {
  BIONIC_PROVIDER_PROCESS_ID,
  bionicCalculationProvider,
  calculateBionicBundleForCheck,
  normalizeBionicProviderConfig,
} from './bionic';
import { playerFlowUnitId } from './playerFlow';
import { catalogProviderConfig, processIdentity } from './processConfig';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

const catalog = processes.filter((process) => process.calculation.providerId === 'bionic');
check('目录恰有一个仿生人过程', catalog.length === 1 && catalog[0]?.id === BIONIC_PROVIDER_PROCESS_ID,
  catalog.map((process) => process.id));
const catalogProcess = catalog[0];
if (!catalogProcess) throw new Error('Missing Bionic process');

const normalized = normalizeBionicProviderConfig(catalogProviderConfig(catalogProcess));
check('目录快照标准化为不可变默认配置', normalized.processId === catalogProcess.id
  && normalized.bionic.battery === DEFAULT_BIONIC_CONFIG.battery
  && normalized.bionic.lubricated === DEFAULT_BIONIC_CONFIG.lubricated
  && normalized.bionic.lubricant === DEFAULT_BIONIC_CONFIG.lubricant
  && normalized.bionic.power === DEFAULT_BIONIC_CONFIG.power
  && normalized.bionic.microchipBedtimeSeconds === 0
  && Object.isFrozen(normalized)
  && Object.isFrozen(normalized.bionic));

const defensive = normalizeBionicProviderConfig({
  processId: catalogProcess.id,
  bionic: {
    battery: 'invalid',
    lubricated: 'yes',
    lubricant: 'Petroleum',
    power: 'impossible',
    microchipBedtimeSeconds: 999,
  },
});
check('非法枚举回退默认且碎片整理时间夹在 0..600 秒', defensive.bionic.battery === 'reusable'
  && defensive.bionic.lubricated
  && defensive.bionic.lubricant === 'CrudeOil'
  && defensive.bionic.power === 'default'
  && defensive.bionic.microchipBedtimeSeconds === 600, defensive);

let rejectedWrongProcess = false;
try {
  normalizeBionicProviderConfig({ processId: 'd:standard', bionic: DEFAULT_BIONIC_CONFIG });
} catch {
  rejectedWrongProcess = true;
}
check('Provider 拒绝非仿生人过程', rejectedWrongProcess);

const scenarios = bionicCalculationProvider.scenarios(
  processIdentity(catalogProcess),
  catalogProviderConfig(catalogProcess),
);
const batteries = new Set(scenarios.map((item) => item.config.bionic.battery));
const lubricants = new Set(scenarios
  .filter((item) => item.config.bionic.lubricated)
  .map((item) => item.config.bionic.lubricant));
const powers = new Set(scenarios.map((item) => item.config.bionic.power));
const microchipSeconds = new Set(scenarios.map((item) => item.config.bionic.microchipBedtimeSeconds));
check('场景覆盖全部三种电池', BIONIC_BATTERIES.every((item) => batteries.has(item.id)), [...batteries]);
check('场景覆盖全部四种润滑剂与关闭润滑', BIONIC_LUBRICANTS.every((item) => lubricants.has(item.id))
  && scenarios.some((item) => !item.config.bionic.lubricated), {
  lubricants: [...lubricants],
  dry: scenarios.some((item) => !item.config.bionic.lubricated),
});
check('场景覆盖全部五档耗电难度', BIONIC_POWER_SETTINGS.every((item) => powers.has(item.id)), [...powers]);
check('场景覆盖关闭、整枚、部分和整周期微芯片产出', [0, BIONIC_MICROCHIP_PRODUCTION_SECONDS, 375, 600]
  .every((seconds) => microchipSeconds.has(seconds)), [...microchipSeconds]);
check('场景覆盖五种人物自行服用药品', MINION_MEDICINES.every((medicine) => (
  scenarios.some((scenario) => scenario.scenarioId === `medicine-${medicine.id}`)
)));
const allFacilityMaterials = new Set(DUPLICANT_FACILITIES
  .map((facility) => facilityUseMaterialId(facility.processId))
  .filter((materialId): materialId is string => materialId != null));
allFacilityMaterials.add(facilityUseMaterialId('b:AstronautTrainingCenter#0', true)!);
const bionicFacilityMaterials = new Set(scenarios.flatMap((scenario) => (
  bionicPorts(scenario.config.bionic as BionicConfig).outputs
    .map((port) => port.materialId)
    .filter((materialId) => allFacilityMaterials.has(materialId))
)));
check('场景覆盖仿生人可用的十二种设施使用输出，并排除淋浴和热水浴缸',
  bionicFacilityMaterials.size === 12
  && !bionicFacilityMaterials.has('ShowerUse')
  && !bionicFacilityMaterials.has('HotTubUse'), [...bionicFacilityMaterials]);
check('场景覆盖仿生人每人每周期一次的被蚋虱叮咬输入',
  scenarios.some((scenario) => scenario.scenarioId === 'mosquito-bite'
    && bionicPorts(scenario.config.bionic as BionicConfig).inputs.some((port) => (
      port.materialId === MOSQUITO_BITE_ID
      && near(flowDisplayValue(port.materialId, port.rate), 1)
    ))));

let actualPorts = 0;
let directSolverPorts = 0;
let formulaSolverPorts = 0;
let playerFormulaPorts = 0;
const parityFailures: string[] = [];
for (const declared of scenarios) {
  const config = bionicCalculationProvider.normalize(declared.config);
  const bundle = bionicCalculationProvider.evaluate({
    identity: processIdentity(catalogProcess),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [catalogProcess.id],
  });
  const authoritative = bionicPorts(config.bionic as BionicConfig);
  const expectedRows = [
    ...authoritative.inputs.map((port) => ({ direction: 'input' as const, port })),
    ...authoritative.outputs.map((port) => ({ direction: 'output' as const, port })),
  ];
  let parity = bundle.visiblePorts.length === expectedRows.length
    && bundle.recipes.length === 1
    && bundle.recipes[0]?.ports.length === expectedRows.length
    && new Set(bundle.visiblePorts.map((port) => port.portKey)).size === bundle.visiblePorts.length;
  for (const expected of expectedRows) {
    const matches = bundle.visiblePorts.filter((port) => port.direction === expected.direction
      && port.materialId === expected.port.materialId);
    const port = matches[0];
    if (matches.length !== 1 || !port
      || port.solverCoefficient.exact.kind !== 'quantity'
      || port.playerValue.display.kind !== 'quantity') {
      parity = false;
      continue;
    }
    parity = parity
      && near(port.solverCoefficient.exact.value, expected.port.rate)
      && near(port.playerValue.display.value, flowDisplayValue(expected.port.materialId, expected.port.rate))
      && port.display.mode === 'coefficient'
      && port.display.unitId === playerFlowUnitId(expected.port.materialId, catalogProcess.unitLabel)
      && JSON.stringify(port.itemMaterial) === JSON.stringify(expected.port.itemMaterial);

    const solverEvidence = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    const playerEvidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
    const shouldBeDirect = expected.port.materialId === 'Oxygen'
      || (expected.direction === 'input'
        && (expected.port.materialId === 'CrudeOil' || expected.port.materialId === 'PhytoOil'));
    if (shouldBeDirect) {
      directSolverPorts += 1;
      parity = parity && solverEvidence.kind === 'direct'
        && solverEvidence.sourceKind === 'game-data';
    } else {
      formulaSolverPorts += 1;
      parity = parity && solverEvidence.kind === 'formula'
        && solverEvidence.coverage.level === 'full'
        && solverEvidence.coverage.mode === 'native';
    }
    playerFormulaPorts += 1;
    parity = parity && playerEvidence.kind === 'formula'
      && playerEvidence.coverage.level === 'full'
      && playerEvidence.coverage.mode === 'native';
  }
  parity = parity
    && bundle.evidence.allEvidence().every((evidence) => evidence.kind !== 'unexplained')
    && bundle.visiblePorts.every((port) => port.playerValue.exact.kind === 'quantity'
      && port.playerValue.exact.unit.id === playerFlowUnitId(port.materialId, catalogProcess.unitLabel));
  if (!parity) parityFailures.push(declared.scenarioId);
  actualPorts += expectedRows.length;
}

check('所有主要场景逐端口与 bionicPorts 完全一致', parityFailures.length === 0, parityFailures);
check('氧气与液体润滑固定量保持直接游戏事实', directSolverPorts > 0, directSolverPorts);
check('电池、固体润滑、粘渣油和微芯片均由原生公式解释', formulaSolverPorts > 0, formulaSolverPorts);
check('每条真实玩家边值均由 full/native 单位投影公式生成', playerFormulaPorts === actualPorts, {
  playerFormulaPorts,
  actualPorts,
});

const reviewBundle = calculateBionicBundleForCheck({
  battery: 'reusable',
  lubricated: true,
  lubricant: 'LubricationStick',
  power: 'vampire',
  microchipBedtimeSeconds: 600,
  services: {
    medicines: { BasicBooster: { enabled: true, mode: 'calculated' } },
  },
});
const batteryPort = reviewBundle.visiblePorts.find((port) => port.portKey.endsWith('/battery'));
const gunkPort = reviewBundle.visiblePorts.find((port) => port.materialId === 'LiquidGunk');
const microchipPort = reviewBundle.visiblePorts.find((port) => port.materialId === 'PowerStationTools');
const medicinePort = reviewBundle.visiblePorts.find((port) => port.materialId === 'BasicBooster');
const batteryDocument = batteryPort
  ? reviewBundle.evidence.projectFormula(batteryPort.solverCoefficient.evidenceKey)
  : undefined;
const gunkDocument = gunkPort
  ? reviewBundle.evidence.projectFormula(gunkPort.solverCoefficient.evidenceKey)
  : undefined;
const microchipDocument = microchipPort
  ? reviewBundle.evidence.projectFormula(microchipPort.solverCoefficient.evidenceKey)
  : undefined;
const medicineDocument = medicinePort
  ? reviewBundle.evidence.projectFormula(medicinePort.solverCoefficient.evidenceKey)
  : undefined;
const facilityBundle = calculateBionicBundleForCheck({
  ...DEFAULT_BIONIC_CONFIG,
  services: { drinkMode: 'juicer' },
});
const facilityPort = facilityBundle.visiblePorts.find((port) => port.materialId === 'JuicerUse');
const facilityDocument = facilityPort
  ? facilityBundle.evidence.projectFormula(facilityPort.solverCoefficient.evidenceKey)
  : undefined;
const biteBundle = calculateBionicBundleForCheck({
  ...DEFAULT_BIONIC_CONFIG,
  services: { receiveBites: true },
});
const bitePort = biteBundle.visiblePorts.find((port) => port.materialId === MOSQUITO_BITE_ID);
const biteDocument = bitePort
  ? biteBundle.evidence.projectFormula(bitePort.solverCoefficient.evidenceKey)
  : undefined;
check('电池公式文档呈现每周期电池质量流与耗电倍率', !!batteryDocument
  && batteryDocument.facts.some((item) => item.label.includes('每周期一块'))
  && batteryDocument.facts.some((item) => item.label.includes('耗电难度倍率')), batteryDocument);
check('固体润滑到粘渣油的文档呈现份数折算与 1:1 质量规则', !!gunkDocument
  && gunkDocument.facts.some((item) => item.label.includes('每周期一根'))
  && gunkDocument.facts.some((item) => item.label.includes('每周期使用'))
  && gunkDocument.facts.some((item) => item.label.includes('质量比')), gunkDocument);
check('自产微芯片文档呈现整理时间、150 秒规则和单枚物理质量流', !!microchipDocument
  && microchipDocument.facts.some((item) => item.label.includes('实际碎片整理时间'))
  && microchipDocument.facts.some((item) => item.label.includes('一枚微芯片所需'))
  && microchipDocument.facts.some((item) => item.label.includes('每周期一枚')), microchipDocument);
check('服药文档分离单份药品物理质量与服用频率', !!medicineDocument
  && medicineDocument.facts.some((item) => item.label.includes('每周期一份维生素'))
  && medicineDocument.facts.some((item) => item.label.includes('每周期服用次数')), medicineDocument);
check('设施使用文档分离单次计数流与仿生人使用频率', !!facilityDocument
  && facilityDocument.facts.some((item) => item.label.includes('每周期一次榨汁机使用'))
  && facilityDocument.facts.some((item) => item.label.includes('每周期设施使用次数'))
  && facilityPort?.playerValue.display.kind === 'quantity'
  && near(
    facilityPort.playerValue.display.value,
    flowDisplayValue('JuicerUse', (1 / 3) * 1000 / 600),
  ), facilityDocument);
check('仿生人叮咬公式固定为每周期一次，不随三周期娱乐日程缩放', !!biteDocument
  && biteDocument.facts.some((item) => item.label.includes('每人每周期一次蚋虱叮咬'))
  && biteDocument.facts.some((item) => item.label.includes('是否计入被蚋虱叮咬'))
  && bitePort?.playerValue.display.kind === 'quantity'
  && near(bitePort.playerValue.display.value, 1), biteDocument);
const documents = [batteryDocument, gunkDocument, microchipDocument, medicineDocument].filter((item) => item != null);
check('公式文档不暴露代码字段名', documents.length === 4 && documents.every((document) => (
  !document.title.includes('bionic.')
  && document.facts.every((item) => !item.label.includes('bionic.') && !item.label.includes('data.'))
)));
check('Provider manifest 与零债务结果一致', bionicCalculationProvider.manifest.maturity === 'native'
  && bionicCalculationProvider.manifest.evidencePolicy.mode === 'native-only'
  && reviewBundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));
const bionicCapabilities = bionicCalculationProvider.capabilities?.(
  processIdentity(catalogProcess),
  catalogProviderConfig(catalogProcess),
) ?? [];
check('全部仿生人可用设施输出被 Provider capability 公开给普通物质来源扫描',
  [...bionicFacilityMaterials].every((materialId) => bionicCapabilities.some((capability) => (
    capability.expose.some((port) => port.direction === 'output' && port.materialId === materialId)
  ))));
check('仿生人的蚋虱叮咬输入被 Provider capability 公开给普通物质去向扫描',
  bionicCapabilities.some((capability) => capability.expose.some((port) => (
    port.direction === 'input' && port.materialId === MOSQUITO_BITE_ID
  ))));

console.log('\n仿生人 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: catalog.length,
  scenarios: scenarios.length,
  actualPorts,
  nativeDirectSolverPorts: directSolverPorts,
  nativeFormulaSolverPorts: formulaSolverPorts,
  playerFormulaPorts,
  explicitUnexplainedPorts: 0,
  batteries: [...batteries],
  lubricants: [...lubricants],
  powers: [...powers],
  microchipSeconds: [...microchipSeconds],
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n仿生人 Provider 专项检查全部通过 ✅');
