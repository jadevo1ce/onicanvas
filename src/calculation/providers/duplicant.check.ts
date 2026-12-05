// Standard Duplicant CalculationProvider regression:
// node --import tsx src/calculation/providers/duplicant.check.ts
import {
  flowDisplayValue,
  foodCaloriesPerKgOf,
  foods,
} from '../../data/database';
import {
  CALORIE_SETTINGS,
  DEFAULT_DUPLICANT_FOOD_ID,
  DUPLICANT_FACILITIES,
  PEE_KG_PER_CYCLE,
  calorieMult,
  duplicantPorts,
  foodRateGs,
  processes,
  type ProcPort,
} from '../../data/processes';
import { MINION_MEDICINES, minionMedicineById } from '../../data/minionServicesModel';
import { MINION_GARNISH_BY_MATERIAL_ID, MINION_GARNISH_DEFINITIONS } from '../../data/minionGarnishModel';
import { DREAM_JOURNAL_ID } from '../../data/duplicantDreamJournalModel';
import { duplicantCaloriesPerCycle } from '../../data/duplicantTraitsModel';
import {
  ATMO_SUIT_REPAIR_ID,
  MOSQUITO_BITE_ID,
  facilityUseMaterialId,
} from '../../data/virtualResources';
import type { MinionMedicineId } from '../../types';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  duplicantCalculationProvider,
  normalizeDuplicantProviderConfig,
  projectDuplicantProviderMaterialPorts,
} from './duplicant';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

const catalog = processes.filter((process) => process.calculation.providerId === 'duplicant');
check('目录恰有一个标准复制人过程', catalog.length === 1, catalog.map((process) => process.id));
const duplicantProcess = catalog[0];
if (!duplicantProcess) throw new Error('Missing standard duplicant process');

const normalized = normalizeDuplicantProviderConfig(catalogProviderConfig(duplicantProcess, {
  foodId: 'Quiche',
  calorieSetting: 'bottomless',
}));
check('顶层食物与饥饿难度进入不可变 Provider 配置', normalized.processId === duplicantProcess.id
  && normalized.foodId === 'Quiche'
  && normalized.calorieSetting === 'bottomless'
  && Object.isFrozen(normalized)
  && Object.isFrozen(normalized.duplicant));
const invalid = normalizeDuplicantProviderConfig(catalogProviderConfig(duplicantProcess, {
  foodId: 'not-a-food',
  calorieSetting: 'not-a-setting',
}));
check('无效食物与难度稳定回退到冰霜汉堡和默认档',
  invalid.foodId === DEFAULT_DUPLICANT_FOOD_ID
  && invalid.foodIds.length === 1
  && invalid.foodIds[0] === DEFAULT_DUPLICANT_FOOD_ID
  && invalid.calorieSetting === 'default', invalid);
const noFood = normalizeDuplicantProviderConfig(catalogProviderConfig(duplicantProcess, {
  foodIds: [],
}));
check('显式空食物列表保持为空，不再回退冰霜汉堡',
  noFood.foodIds.length === 0 && noFood.foodId == null, noFood);

const scenarios = duplicantCalculationProvider.scenarios(
  processIdentity(duplicantProcess),
  catalogProviderConfig(duplicantProcess),
);
const calorieIds = new Set(CALORIE_SETTINGS.map((setting) => setting.id));
const defaultCalorieIds = new Set(scenarios
  .filter((scenario) => scenario.config.foodId === DEFAULT_DUPLICANT_FOOD_ID)
  .map((scenario) => scenario.config.calorieSetting));
const quicheCalorieIds = new Set(scenarios
  .filter((scenario) => scenario.config.foodId === 'Quiche')
  .map((scenario) => scenario.config.calorieSetting));
const defaultFoodIds = new Set(scenarios
  .filter((scenario) => scenario.config.foodId && scenario.config.calorieSetting === 'default')
  .map((scenario) => scenario.config.foodId));
check('场景覆盖默认汉堡与其他实际食物的全部饥饿档位',
  [...calorieIds].every((id) => defaultCalorieIds.has(id) && quicheCalorieIds.has(id)), {
    defaultFood: [...defaultCalorieIds],
    quiche: [...quicheCalorieIds],
  });
check('场景覆盖游戏数据中的每一种食物热量密度',
  (foods as { id: string }[]).every((food) => defaultFoodIds.has(food.id)), {
    expected: foods.length,
    actual: defaultFoodIds.size,
  });
check('场景覆盖直接排污和三种厕所使用方式', ['pee', 'flush', 'wall', 'outhouse'].every((mode) => (
  scenarios.some((scenario) => scenario.config.duplicant.wasteMode === mode)
)));
check('场景覆盖五种人物自行服用药品', MINION_MEDICINES.every((medicine) => (
  scenarios.some((scenario) => scenario.scenarioId === `medicine/${medicine.id}`)
)));
check('场景分别覆盖食盐与鱼子酱餐桌佐料', MINION_GARNISH_DEFINITIONS.every((definition) => (
  scenarios.some((scenario) => scenario.scenarioId === `garnish/${definition.kind}`)
)));
check('场景覆盖每人每周期一次的被蚋虱叮咬输入',
  scenarios.some((scenario) => scenario.scenarioId === 'mosquito-bite'
    && duplicantPorts(duplicantProcess, scenario.config.duplicant).inputs.some((port) => (
      port.materialId === MOSQUITO_BITE_ID
      && near(flowDisplayValue(port.materialId, port.rate), 1)
    ))));
check('场景覆盖默认耐久下平均穿戴半周期的气压服修复输入',
  scenarios.some((scenario) => scenario.scenarioId === 'atmo-suit/default-half-cycle'
    && duplicantPorts(duplicantProcess, scenario.config.duplicant).inputs.some((port) => (
      port.materialId === ATMO_SUIT_REPAIR_ID
      && near(flowDisplayValue(port.materialId, port.rate), 0.05)
    ))));
check('场景覆盖默认 21 格睡眠的睡衣做梦输出',
  scenarios.some((scenario) => scenario.scenarioId === 'pajama-dreaming/default-21-blocks'
    && duplicantPorts(duplicantProcess, scenario.config.duplicant).outputs.some((port) => (
      port.materialId === DREAM_JOURNAL_ID
      && near(flowDisplayValue(port.materialId, port.rate), 1.75)
    ))));
const standardFacilityMaterials = new Set(DUPLICANT_FACILITIES
  .map((facility) => facilityUseMaterialId(facility.processId))
  .filter((materialId): materialId is string => materialId != null));
standardFacilityMaterials.add(facilityUseMaterialId('b:AstronautTrainingCenter#0', true)!);
check('场景覆盖全部十九种标准复制人设施使用输出',
  standardFacilityMaterials.size === 19
  && [...standardFacilityMaterials].every((materialId) => scenarios.some((scenario) => (
    duplicantPorts(duplicantProcess, scenario.config.duplicant).outputs
      .some((port) => port.materialId === materialId)
  ))), [...standardFacilityMaterials]);

function expectedPorts(config: (typeof scenarios)[number]['config']): { inputs: ProcPort[]; outputs: ProcPort[] } {
  const base = duplicantPorts(duplicantProcess, config.duplicant, config.calorieSetting, config.fixedPopulation);
  const multiplier = calorieMult(config.calorieSetting);
  const foodPortIndex = base.inputs.findIndex((port) => (
    port.materialId === DEFAULT_DUPLICANT_FOOD_ID || port.materialId === 'Food'
  ));
  const selectedFoodId = config.foodIds[0] ?? DEFAULT_DUPLICANT_FOOD_ID;
  return {
    inputs: base.inputs.map((port, index) => {
      if (index !== foodPortIndex) return port;
      const density = foodCaloriesPerKgOf(selectedFoodId);
      if (density == null) throw new Error(`Missing food density for ${selectedFoodId}`);
      return {
        materialId: selectedFoodId,
        rate: foodRateGs(duplicantCaloriesPerCycle(duplicantProcess.foodKcalPerCycle ?? 0, multiplier, config.duplicant, config.fixedPopulation), density),
      };
    }),
    outputs: base.outputs,
  };
}

let actualPorts = 0;
let directSolverPorts = 0;
let formulaSolverPorts = 0;
let playerFormulaPorts = 0;
const parityFailures: string[] = [];
for (const declared of scenarios) {
  const config = duplicantCalculationProvider.normalize(declared.config);
  const bundle = duplicantCalculationProvider.evaluate({
    identity: processIdentity(duplicantProcess),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [duplicantProcess.id],
  });
  const expected = expectedPorts(config);
  const expectedRows = [
    ...expected.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...expected.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  let parity = bundle.visiblePorts.length === expectedRows.length
    && bundle.recipes.length === 1
    && bundle.recipes[0]?.ports.length === expectedRows.length
    && new Set(bundle.visiblePorts.map((port) => port.portKey)).size === bundle.visiblePorts.length;
  for (const row of expectedRows) {
    const port = bundle.visiblePorts.find((candidate) => candidate.direction === row.direction
      && candidate.materialId === row.port.materialId
      && Number(candidate.portKey.split('/').at(-1)) === row.index);
    if (!port || port.solverCoefficient.exact.kind !== 'quantity' || port.playerValue.display.kind !== 'quantity') {
      parity = false;
      continue;
    }
    parity = parity
      && near(port.solverCoefficient.exact.value, row.port.rate)
      && near(port.playerValue.display.value, flowDisplayValue(row.port.materialId, row.port.rate));
    const solverEvidence = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    const playerEvidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
    const isWastePort = row.direction === 'output' && row.port.materialId === 'DirtyWater';
    const isMedicinePort = row.direction === 'input'
      && minionMedicineById.has(row.port.materialId as MinionMedicineId);
    const isFacilityPort = row.direction === 'output' && standardFacilityMaterials.has(row.port.materialId);
    const isBitePort = row.direction === 'input' && row.port.materialId === MOSQUITO_BITE_ID;
    const isAtmoSuitRepairPort = row.direction === 'input' && row.port.materialId === ATMO_SUIT_REPAIR_ID;
    const isDreamJournalPort = row.direction === 'output' && row.port.materialId === DREAM_JOURNAL_ID;
    const isGarnishPort = row.direction === 'input' && MINION_GARNISH_BY_MATERIAL_ID.has(
      row.port.materialId as 'TableSalt' | 'Caviar',
    );
    const isBreathingPort = (row.direction === 'input' && ['Oxygen', 'ContaminatedOxygen'].includes(row.port.materialId))
      || (row.direction === 'output' && row.port.materialId === 'CarbonDioxide');
    const isFlatulencePort = row.direction === 'output' && row.port.materialId === 'Methane';
    const isCalculated = isFlatulencePort || isBreathingPort || isWastePort || isMedicinePort || isFacilityPort || isBitePort || isAtmoSuitRepairPort
      || isGarnishPort || isDreamJournalPort || config.foodIds.includes(row.port.materialId);
    if (isCalculated) {
      formulaSolverPorts += 1;
      parity = parity && solverEvidence.kind === 'formula'
        && solverEvidence.coverage.level === 'full'
        && solverEvidence.coverage.mode === 'native';
    } else {
      directSolverPorts += 1;
      parity = parity && solverEvidence.kind === 'direct' && solverEvidence.sourceKind === 'game-data';
    }
    playerFormulaPorts += 1;
    parity = parity && playerEvidence.kind === 'formula'
      && playerEvidence.coverage.level === 'full'
      && playerEvidence.coverage.mode === 'native';
  }
  parity = parity && bundle.evidence.allEvidence().every((evidence) => evidence.kind !== 'unexplained');
  if (!parity) parityFailures.push(declared.scenarioId);
  actualPorts += expectedRows.length;
}
check('所有声明场景逐端口与同一 Provider 公式结果完全一致', parityFailures.length === 0, parityFailures);
check('耗气量和二氧化碳由原生呼吸公式推导，不伪装为固定游戏事实', directSolverPorts === 0, directSolverPorts);
const sanitationPortCount = scenarios.reduce((total, scenario) => {
  const ports = duplicantPorts(duplicantProcess, scenario.config.duplicant, scenario.config.calorieSetting, scenario.config.fixedPopulation);
  return total
    + Math.max(0, ports.inputs.length - duplicantProcess.inputs.length)
    + Math.max(0, ports.outputs.length - duplicantProcess.outputs.length);
}, 0);
check('呼吸、真实食物、设施使用、服药与直接排污端口均由原生公式产生',
  formulaSolverPorts === scenarios.length * 3 + sanitationPortCount, formulaSolverPorts);
check('每条玩家边值都有 full/native 单位投影公式', playerFormulaPorts === actualPorts, {
  playerFormulaPorts,
  actualPorts,
});

const bottomlessQuiche = scenarios.find((scenario) => scenario.config.foodId === 'Quiche'
  && scenario.config.calorieSetting === 'bottomless'
  && scenario.config.duplicant.wasteMode !== 'pee');
if (!bottomlessQuiche) throw new Error('Missing Bottomless Stomach + Quiche scenario');
const quicheBundle = duplicantCalculationProvider.evaluate({
  identity: processIdentity(duplicantProcess),
  config: duplicantCalculationProvider.normalize(bottomlessQuiche.config),
  gameDataVersion: 'builtin',
  activeRecipeIds: [duplicantProcess.id],
});
const quichePort = quicheBundle.visiblePorts.find((port) => port.direction === 'input' && port.materialId === 'Quiche');
const quicheDocument = quichePort ? quicheBundle.evidence.projectFormula(quichePort.playerValue.evidenceKey) : undefined;
const quicheDensity = foodCaloriesPerKgOf('Quiche') ?? 0;
const expectedQuicheRate = foodRateGs(2000, quicheDensity);
check('无底胃 + 蘑菇乳蛋饼的 solver 系数为 2000÷6400 kg/周期·人',
  quichePort?.solverCoefficient.exact.kind === 'quantity'
  && near(quichePort.solverCoefficient.exact.value, expectedQuicheRate), quichePort?.solverCoefficient.exact);
check('无底胃 + 蘑菇乳蛋饼的玩家边值为 2000 kcal/周期·人',
  quichePort?.playerValue.display.kind === 'quantity'
  && near(quichePort.playerValue.display.value, 2000), quichePort?.playerValue.display);
check('食物公式文档包含基础卡路里、难度倍率和实际食物热量密度', !!quicheDocument
  && quicheDocument.steps.length >= 2
  && quicheDocument.facts.some((item) => item.label.includes('基础卡路里') && item.value.kind === 'quantity' && near(item.value.value, 1000))
  && quicheDocument.facts.some((item) => item.label.includes('饥饿难度倍率') && item.value.kind === 'quantity' && near(item.value.value, 2))
  && quicheDocument.facts.some((item) => item.label.includes('蘑菇乳蛋饼热量密度') && item.value.kind === 'quantity' && near(item.value.value, 6400)), quicheDocument);
check('食物公式文档不暴露代码字段名', !!quicheDocument
  && !quicheDocument.title.includes('duplicant.')
  && quicheDocument.facts.every((item) => !item.label.includes('duplicant.') && !item.label.includes('data.')));

const wasteUseFormulaDocument = (mode: 'flush' | 'wall' | 'outhouse', materialId: string) => {
  const declared = scenarios.find((scenario) => scenario.scenarioId === `waste/${mode}`);
  if (!declared) return undefined;
  const bundle = duplicantCalculationProvider.evaluate({
    identity: processIdentity(duplicantProcess),
    config: duplicantCalculationProvider.normalize(declared.config),
    gameDataVersion: 'builtin',
    activeRecipeIds: [duplicantProcess.id],
  });
  const port = bundle.visiblePorts.find((candidate) => candidate.direction === 'output' && candidate.materialId === materialId);
  return port ? bundle.evidence.projectFormula(port.solverCoefficient.evidenceKey) : undefined;
};
const flushWasteDocument = wasteUseFormulaDocument('flush', 'FlushToiletUse');
check('抽水马桶选择解释为每周期一次普通使用事件', !!flushWasteDocument
  && flushWasteDocument.facts.some((item) => item.label.includes('每周期一次抽水马桶使用')
    && item.value.kind === 'quantity'), flushWasteDocument);
const outhouseWasteDocument = wasteUseFormulaDocument('outhouse', 'OuthouseUse');
check('户外厕所选择解释为每周期一次普通使用事件', !!outhouseWasteDocument
  && outhouseWasteDocument.facts.some((item) => item.label.includes('每周期一次户外厕所使用')
    && item.value.kind === 'quantity'), outhouseWasteDocument);

const vitaminScenario = scenarios.find((scenario) => scenario.scenarioId === 'medicine/BasicBooster');
const vitaminBundle = vitaminScenario ? duplicantCalculationProvider.evaluate({
  identity: processIdentity(duplicantProcess),
  config: duplicantCalculationProvider.normalize(vitaminScenario.config),
  gameDataVersion: 'builtin',
  activeRecipeIds: [duplicantProcess.id],
}) : undefined;
const vitaminPort = vitaminBundle?.visiblePorts.find((port) => port.materialId === 'BasicBooster');
const vitaminDocument = vitaminPort
  ? vitaminBundle?.evidence.projectFormula(vitaminPort.solverCoefficient.evidenceKey)
  : undefined;
check('服药公式明确分离单份药品物理质量与每周期服用次数', !!vitaminDocument
  && vitaminDocument.facts.some((item) => item.label.includes('每周期一份维生素'))
  && vitaminDocument.facts.some((item) => item.label.includes('每周期服用次数')),
vitaminDocument);

const biteScenario = scenarios.find((scenario) => scenario.scenarioId === 'mosquito-bite');
const biteBundle = biteScenario ? duplicantCalculationProvider.evaluate({
  identity: processIdentity(duplicantProcess),
  config: duplicantCalculationProvider.normalize(biteScenario.config),
  gameDataVersion: 'builtin',
  activeRecipeIds: [duplicantProcess.id],
}) : undefined;
const bitePort = biteBundle?.visiblePorts.find((port) => (
  port.direction === 'input' && port.materialId === MOSQUITO_BITE_ID
));
const biteDocument = bitePort
  ? biteBundle?.evidence.projectFormula(bitePort.solverCoefficient.evidenceKey)
  : undefined;
check('复制人叮咬公式明确为行为事件，不套用娱乐设施持续周期', !!biteDocument
  && biteDocument.facts.some((item) => item.label.includes('每人每周期一次蚋虱叮咬'))
  && biteDocument.facts.some((item) => item.label.includes('是否计入被蚋虱叮咬'))
  && bitePort?.playerValue.display.kind === 'quantity'
  && near(bitePort.playerValue.display.value, 1), biteDocument);

const projection = projectDuplicantProviderMaterialPorts(duplicantProcess, {
  kind: 'process',
  processId: duplicantProcess.id,
  recipeIds: [duplicantProcess.id],
  foodId: 'Quiche',
  calorieSetting: 'bottomless',
});
check('画布/solver 统一投影返回实际食物而不是抽象 Food',
  projection.inputs.some((port) => port.materialId === 'Quiche' && near(port.rate, expectedQuicheRate))
  && !projection.inputs.some((port) => port.materialId === 'Food'), projection.inputs);
const juicerProjection = projectDuplicantProviderMaterialPorts(duplicantProcess, {
  kind: 'process',
  processId: duplicantProcess.id,
  recipeIds: [duplicantProcess.id],
  duplicant: {
    ...normalized.duplicant,
    services: {
      ...normalized.duplicant.services,
      drinkMode: 'juicer',
    },
  },
});
check('画布/solver 统一投影把榨汁机选择转为 1 次/周期·人的普通事件输出',
  juicerProjection.outputs.some((port) => (
    port.materialId === 'JuicerUse'
    && near(flowDisplayValue(port.materialId, port.rate), 1)
  )), juicerProjection.outputs);
const duplicantCapabilities = duplicantCalculationProvider.capabilities?.(
  processIdentity(duplicantProcess),
  catalogProviderConfig(duplicantProcess),
) ?? [];
check('全部设施使用输出被 Provider capability 公开给普通物质来源扫描',
  [...standardFacilityMaterials].every((materialId) => duplicantCapabilities.some((capability) => (
    capability.expose.some((port) => port.direction === 'output' && port.materialId === materialId)
  ))));
check('蚋虱叮咬输入被 Provider capability 公开给普通物质去向扫描',
  duplicantCapabilities.some((capability) => capability.expose.some((port) => (
    port.direction === 'input' && port.materialId === MOSQUITO_BITE_ID
  ))));
check('气压服修复需求被 Provider capability 公开给普通物质来源扫描',
  duplicantCapabilities.some((capability) => capability.expose.some((port) => (
    port.direction === 'input' && port.materialId === ATMO_SUIT_REPAIR_ID
  ))));
check('梦境日志输出被 Provider capability 公开给普通物质来源扫描',
  duplicantCapabilities.some((capability) => capability.expose.some((port) => (
    port.direction === 'output' && port.materialId === DREAM_JOURNAL_ID
  ))));
check('每一种真实食物都公开“复制人食物”去向 capability',
  (foods as { id: string; calories?: number }[])
    .filter((food) => typeof food.calories === 'number' && food.calories > 0)
    .every((food) => duplicantCapabilities.some((capability) => (
      capability.label === '复制人食物'
      && capability.capabilityId === `food:${food.id}`
      && capability.expose.some((port) => port.direction === 'input' && port.materialId === food.id)
    ))));
check('食盐与鱼子酱输入都由 Provider capability 公开', MINION_GARNISH_DEFINITIONS.every((definition) => (
  duplicantCapabilities.some((capability) => capability.expose.some((port) => (
    port.direction === 'input' && port.materialId === definition.materialId
  )))
)));
check('Provider manifest 与零债务运行结果一致',
  duplicantCalculationProvider.manifest.maturity === 'native'
  && duplicantCalculationProvider.manifest.evidencePolicy.mode === 'native-only'
  && quicheBundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));

console.log('\n标准复制人 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: catalog.length,
  scenarios: scenarios.length,
  actualPorts,
  nativeDirectSolverPorts: directSolverPorts,
  nativeFormulaSolverPorts: formulaSolverPorts,
  playerFormulaPorts,
  explicitUnexplainedPorts: 0,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n标准复制人 Provider 专项检查全部通过 ✅');
