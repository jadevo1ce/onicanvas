import { processById } from '../../data/processes';
import { flowDisplayValue } from '../../data/database';
import {
  DEFAULT_PLANT_CONFIG,
  OXY_CORAL_OXYGEN_G_S,
  operationalPlantConfig,
  plantAllowsMutation,
  plantCalculationRecord,
  plantPorts,
} from '../../data/plantModel';
import { CRITTERTRAP_PREY, FLYTRAP_PREY } from '../../data/liveCritter';
import {
  GRUBGRUB_TENDING_ID,
  MIMIKA_TENDING_ID,
  SWEETLE_TENDING_ID,
} from '../../data/virtualResources';
import type { PlantConfig } from '../../types';
import type { NativeCalculationEvidence, ProcessCalculationBundle, ProcessIdentity } from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { compareRational, rationalFromIntegers } from '../../explain/core/rational';
import { replaySourceQuantity } from '../integration/sourceFormula';
import { projectProcessNodeProviderRecipes } from '../integration/solverProjection';
import { solveIntMinMax } from '../../solver/linsolve';
import {
  calculatePlantBundleForCheck,
  normalizePlantProviderConfig,
  plantCalculationProvider,
} from './plant';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function sourcePorts(plantId: string, config: PlantConfig) {
  const ports = plantPorts(plantId, config);
  return [
    ...ports.inputs.map((port, index) => ({ direction: 'input' as const, index, port })),
    ...ports.outputs.map((port, index) => ({ direction: 'output' as const, index, port })),
  ];
}

function key(direction: 'input' | 'output', materialId: string, index: number): string {
  return `${direction}/${materialId}/${index}`;
}

function assertBundleParity(
  identity: ProcessIdentity,
  config: PlantConfig,
  bundle: ProcessCalculationBundle,
  scenarioLabel: string,
): Readonly<{ total: number; formula: number; direct: number; unexplained: number }> {
  const expected = sourcePorts(identity.entityId, config);
  const actual = new Map(bundle.visiblePorts.map((port) => {
    const index = Number(port.portKey.split('/').at(-1));
    return [key(port.direction, port.materialId, index), port] as const;
  }));
  let parity = expected.length === actual.size;
  let formula = 0;
  let direct = 0;
  let unexplained = 0;
  for (const row of expected) {
    const explained = actual.get(key(row.direction, row.port.materialId, row.index));
    if (!explained || explained.solverCoefficient.exact.kind !== 'quantity') {
      parity = false;
      continue;
    }
    parity = parity && near(explained.solverCoefficient.exact.value, row.port.rate);
    parity = parity && explained.playerValue.display.kind === 'quantity'
      && near(explained.playerValue.display.value, flowDisplayValue(row.port.materialId, row.port.rate));
    parity = parity && explained.playerValue.exact.kind === 'quantity'
      && explained.playerValue.exact.unit.symbol.endsWith('·株');
    const evidence = bundle.evidence.evidence(explained.playerValue.evidenceKey);
    const solverEvidence = bundle.evidence.evidence(explained.solverCoefficient.evidenceKey);
    if (row.port.calculation) {
      if (solverEvidence.kind === 'formula') formula += 1;
      if (solverEvidence.kind === 'direct') direct += 1;
      parity = parity
        && (solverEvidence.kind === 'formula' || solverEvidence.kind === 'direct')
        && solverEvidence.coverage.level === 'full'
        && solverEvidence.coverage.mode === 'native'
        && evidence.kind === 'formula'
        && evidence.coverage.level === 'full'
        && evidence.coverage.mode === 'native';
      if (solverEvidence.kind === 'formula') {
        const document = bundle.evidence.projectFormula(solverEvidence.key);
        parity = parity && !!document
          && document.facts.every((item) => !item.label.includes('plant.') && !item.label.includes('data.'));
      }
    } else {
      unexplained += 1;
      parity = parity && evidence.kind === 'unexplained'
        && evidence.owner === 'calculation-provider/plant'
        && !!evidence.expiresAtPhase;
    }
  }
  check(`${identity.entityName} · ${scenarioLabel}：Bundle 与旧植物端口逐值一致且证据分类诚实`, parity, {
    expected: expected.map((row) => [row.direction, row.port.materialId, row.port.rate, row.port.calculation?.kind]),
    actual: [...actual.values()].map((port) => [port.direction, port.materialId, port.solverCoefficient.exact]),
  });
  return Object.freeze({ total: expected.length, formula, direct, unexplained });
}

const plantProcesses = [...processById.values()]
  .filter((process) => process.calculation.providerId === 'plant')
  .sort((left, right) => left.id.localeCompare(right.id));

check('目录中的植物过程已找到', plantProcesses.length >= 30, plantProcesses.map((process) => process.id));

let totalPorts = 0;
let formulaPorts = 0;
let directPorts = 0;
let unexplainedPorts = 0;
let evaluatedScenarios = 0;
for (const process of plantProcesses) {
  const identity = processIdentity(process);
  const catalog = catalogProviderConfig(process, { plant: { ...DEFAULT_PLANT_CONFIG } });
  const normalizedFromCatalog = normalizePlantProviderConfig(catalog);
  check(`${process.entityName}：目录快照可直接标准化`, normalizedFromCatalog.plantId === process.entityId);
  const scenarios = plantCalculationProvider.scenarios(identity, catalog);
  const supportsGrowthOutput = plantCalculationRecord(process.entityId, {
    ...operationalPlantConfig(process.entityId),
    output: 'growth',
  }).ports.outputs.some((port) => port.materialId === process.entityId);
  const declaresGrowthOutput = scenarios.some((scenario) => scenario.scenarioId === 'growth-output');
  const expectedCoreScenarios = 4 + (plantAllowsMutation(process.entityId) ? 1 : 0);
  check(`${process.entityName}：包含主要配置场景`,
    scenarios.length >= expectedCoreScenarios + (supportsGrowthOutput ? 1 : 0),
    scenarios.map((item) => item.scenarioId));
  check(`${process.entityName}：只在真实产生植物本体端口时声明生长度场景`,
    declaresGrowthOutput === supportsGrowthOutput,
    { declaresGrowthOutput, supportsGrowthOutput });
  const expectedPrey = process.entityId === 'FlyTrapPlant'
    ? FLYTRAP_PREY
    : process.entityId === 'CritterTrapPlant'
      ? CRITTERTRAP_PREY
      : [];
  if (expectedPrey.length > 0) {
    const coveredPrey = new Set(scenarios.map((item) => (
      plantCalculationProvider.normalize(item.config).plant as PlantConfig
    ).prey));
    check(`${process.entityName}：全部动态猎物都有目录场景`,
      expectedPrey.every((prey) => coveredPrey.has(prey.entityId)),
      expectedPrey.filter((prey) => !coveredPrey.has(prey.entityId)).map((prey) => prey.entityId));
  }
  for (const scenario of scenarios) {
    const config = plantCalculationProvider.normalize(scenario.config);
    const bundle = plantCalculationProvider.evaluate({
      identity,
      config,
      gameDataVersion: 'builtin',
      activeRecipeIds: scenario.activeRecipeIds ?? [process.id],
      ...(scenario.graphContext ? { graphContext: scenario.graphContext } : {}),
    });
    const result = assertBundleParity(identity, config.plant as PlantConfig, bundle, scenario.label);
    totalPorts += result.total;
    formulaPorts += result.formula;
    directPorts += result.direct;
    unexplainedPorts += result.unexplained;
    evaluatedScenarios += 1;
  }
}

const wheatProcess = processById.get('p:ColdWheat');
if (!wheatProcess) throw new Error('Missing ColdWheat process fixture');
const wheatBundle = calculatePlantBundleForCheck(processIdentity(wheatProcess), DEFAULT_PLANT_CONFIG).bundle;
for (const [materialId, amount, numerator] of [['Water', 20, 100n], ['Dirt', 5, 25n]] as const) {
  const port = wheatBundle.visiblePorts.find((candidate) => candidate.direction === 'input' && candidate.materialId === materialId);
  const document = port && wheatBundle.evidence.projectFormula(port.solverCoefficient.evidenceKey);
  const proof = port && replaySourceQuantity(port.solverCoefficient, wheatBundle.evidence);
  check(`小麦${materialId}原生解释使用${amount}kg/周期事实并披露稳态校准来源`,
    !!document && document.facts.some((item) => item.value.kind === 'quantity'
      && item.value.unit.id === 'kg/cycle/process' && item.value.value === amount
      && wheatBundle.evidence.sourceKind?.(item.sourceId) === 'model-rule'
      && item.sourceLabel === '水肥需求的周期账本校准'),
    document);
  check(`小麦${materialId}从周期事实经单位转换保留精确源证明，不用输出值猜分数`,
    !!proof && compareRational(proof.value, rationalFromIntegers(numerator, 3n)!) === 0
      && proof.provenance.kind === 'native-formula'
      && proof.provenance.sourceIds.includes('plant.source.cultivation-cycle')
      && port?.solverCoefficient.exact.kind === 'quantity'
      && Math.abs(port.solverCoefficient.exact.value * 0.6 - amount) < 1e-12,
    proof);
}
const beanProcess = processById.get('p:BeanPlant');
if (!beanProcess) throw new Error('Missing BeanPlant process fixture');
const beanBundle = calculatePlantBundleForCheck(processIdentity(beanProcess), DEFAULT_PLANT_CONFIG).bundle;
const beanDirt = beanBundle.visiblePorts.find((port) => port.direction === 'input' && port.materialId === 'Dirt');
const beanProof = beanDirt && replaySourceQuantity(beanDirt.solverCoefficient, beanBundle.evidence);
const beanDocument = beanDirt && beanBundle.evidence.projectFormula(beanDirt.solverCoefficient.evidenceKey);
check('豆类泥土通过显式规划取整得到5kg/周期，同时保留8.333334原始事实和独立规则来源',
  beanDirt?.solverCoefficient.exact.kind === 'quantity' && Math.abs(beanDirt.solverCoefficient.exact.value - 25 / 3) < 1e-12
    && !!beanProof && compareRational(beanProof.value, rationalFromIntegers(25n, 3n)!) === 0
    && beanDocument?.facts.some((item) => item.value.kind === 'quantity' && item.value.value === 8.333334
      && beanBundle.evidence.sourceKind?.(item.sourceId) === 'game-data') === true
    && beanDocument.steps.some((step) => step.ruleSourceId === 'plant.source.planning-precision')
    && !beanProof.provenance.sourceIds.includes('plant.source.cultivation-cycle'),
  { beanProof, beanDocument });

const oxyCoralProcess = processById.get('p:OxyCoral');
if (!oxyCoralProcess) throw new Error('Missing OxyCoral process fixture');
const oxyCoralBundle = calculatePlantBundleForCheck(processIdentity(oxyCoralProcess), {
  ...DEFAULT_PLANT_CONFIG,
  oxyCoralLit: true,
  oxyCoralLitFraction: 0.4,
}).bundle;
const oxyCoralOxygen = oxyCoralBundle.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Oxygen');
const oxyCoralDocument = oxyCoralOxygen && oxyCoralBundle.evidence.projectFormula(oxyCoralOxygen.solverCoefficient.evidenceKey);
check('烟囱珊瑚 Provider 把周期充足占比作为当前设置因子解释',
  oxyCoralOxygen?.solverCoefficient.exact.kind === 'quantity'
    && near(oxyCoralOxygen.solverCoefficient.exact.value, OXY_CORAL_OXYGEN_G_S * 0.4)
    && oxyCoralDocument?.facts.some((item) => item.label === '平均光照充足占比'
      && item.value.kind === 'quantity' && item.value.value === 0.4
      && oxyCoralBundle.evidence.sourceKind?.(item.sourceId) === 'player-setting') === true,
  oxyCoralDocument);

const sampleProcess = processById.get('p:PrickleFlower');
if (!sampleProcess) throw new Error('Missing PrickleFlower process fixture');
const sampleIdentity = processIdentity(sampleProcess);
const normalizedLegacyCoverage = normalizePlantProviderConfig({
  plantId: 'PrickleFlower',
  plant: { ...DEFAULT_PLANT_CONFIG, pollination: 'mimika', pollinationCoverage: 0.5 },
});
check('Provider 标准化会丢弃旧部分覆盖率字段',
  normalizedLegacyCoverage.plant.pollination === 'mimika'
  && normalizedLegacyCoverage.plant.pollinationCoverage == null,
  normalizedLegacyCoverage.plant);
const critterTrapProcess = processById.get('p:CritterTrapPlant');
if (!critterTrapProcess) throw new Error('Missing CritterTrapPlant process fixture');
const normalizedLegacyCritterTrap = normalizePlantProviderConfig({
  plantId: 'CritterTrapPlant',
  plant: { ...DEFAULT_PLANT_CONFIG, prey: 'Hatch', mutation: 'loadedWithFruit' },
});
const critterTrapBundle = calculatePlantBundleForCheck(
  processIdentity(critterTrapProcess),
  { ...DEFAULT_PLANT_CONFIG, prey: 'Hatch' },
).bundle;
const plantMeatPort = critterTrapBundle.visiblePorts.find((port) => port.materialId === 'PlantMeat');
const plantMeatDocument = plantMeatPort
  ? critterTrapBundle.evidence.projectFormula(plantMeatPort.solverCoefficient.evidenceKey)
  : undefined;
check('捕草 Provider 清除旧画布残留变异，且不再声明变异场景',
  normalizedLegacyCritterTrap.plant.mutation == null
    && !plantCalculationProvider.scenarios(
      processIdentity(critterTrapProcess),
      { plantId: 'CritterTrapPlant', plant: DEFAULT_PLANT_CONFIG },
    ).some((scenario) => scenario.scenarioId.includes('mutated')),
  normalizedLegacyCritterTrap.plant);
const normalizedLegacyMimika = normalizePlantProviderConfig({
  plantId: 'ButterflyPlant',
  plant: { ...DEFAULT_PLANT_CONFIG, mutation: 'loadedWithFruit', pollination: 'mimika' },
});
const normalizedBonbon = normalizePlantProviderConfig({
  plantId: 'SpaceTree',
  plant: { ...DEFAULT_PLANT_CONFIG, mutation: 'loadedWithFruit', spaceTreeMode: 'wood', spaceTreeLux: 500 },
});
check('拟芽 Provider 清除旧画布残留变异与非法拟蛾授粉，糖心树 Provider 保留合法变异',
  normalizedLegacyMimika.plant.mutation == null
    && normalizedLegacyMimika.plant.pollination == null
    && normalizedBonbon.plant.mutation === 'loadedWithFruit'
    && !plantCalculationProvider.scenarios(
      processIdentity(processById.get('p:ButterflyPlant')!),
      { plantId: 'ButterflyPlant', plant: DEFAULT_PLANT_CONFIG },
    ).some((scenario) => scenario.scenarioId === 'yield-mutation')
    && plantCalculationProvider.scenarios(
      processIdentity(processById.get('p:SpaceTree')!),
      { plantId: 'SpaceTree', plant: DEFAULT_PLANT_CONFIG },
    ).some((scenario) => scenario.scenarioId === 'yield-mutation'),
  { mimika: normalizedLegacyMimika.plant, bonbon: normalizedBonbon.plant });
check('植物肉公式证据直接公开游戏数据中的10kg/次消化',
  !!plantMeatDocument?.facts.some((fact) => fact.label === '每次消化的植物肉产量'
    && fact.value.kind === 'quantity'
    && near(fact.value.value, 10)),
  plantMeatDocument);
const sampleConfig: PlantConfig = {
  ...DEFAULT_PLANT_CONFIG,
  mutation: 'loadedWithFruit',
  farmStation: true,
  farmStationFarmingLevel: 5,
  pollination: 'mimika',
  considerSeeds: true,
  farmingLevel: 10,
  considerShell: true,
};
const sample = calculatePlantBundleForCheck(sampleIdentity, sampleConfig);
const sampleEvidence = sample.bundle.visiblePorts
  .map((port) => sample.bundle.evidence.evidence(port.playerValue.evidenceKey))
  .filter((evidence): evidence is Extract<NativeCalculationEvidence, { kind: 'formula' }> => evidence.kind === 'formula');
const sampleDocument = sampleEvidence[0] ? sample.bundle.evidence.projectFormula(sampleEvidence[0].key) : undefined;
check('普通植物的动态端口生成可重放公式文档', !!sampleDocument && sampleDocument.steps.length > 0);
check('公式文档只使用玩家术语，不在标题与事实标签显示内部字段名', !!sampleDocument
  && !sampleDocument.title.includes('PrickleFlower')
  && sampleDocument.facts.every((item) => !item.label.includes('plant.') && !item.label.includes('data.')),
sampleDocument);
check('复杂普通配置的每个实际端口都有原生公式', sample.bundle.visiblePorts.length > 0
  && sample.bundle.visiblePorts.every((port) => sample.bundle.evidence.evidence(port.playerValue.evidenceKey).kind === 'formula'),
sample.bundle.diagnostics);

const naturalSample = calculatePlantBundleForCheck(sampleIdentity, {
  ...DEFAULT_PLANT_CONFIG,
  harvestMode: 'natural',
  considerSeeds: true,
  farmingLevel: 30,
  considerShell: true,
});
const naturalCropPort = naturalSample.bundle.visiblePorts.find((port) => port.materialId === 'PrickleFruit');
const naturalCropDocument = naturalCropPort
  ? naturalSample.bundle.evidence.projectFormula(naturalCropPort.solverCoefficient.evidenceKey)
  : undefined;
check('自然掉落 Provider 公式公开“生长加等待”后的事件频率，且不生成植物外壳端口',
  !!naturalCropDocument
    && naturalCropDocument.facts.some((item) => item.label === '成熟加 OldAge 等待后的自然掉落频率'
      && item.value.kind === 'quantity'
      && near(item.value.value, 0.1))
    && !naturalSample.bundle.visiblePorts.some((port) => port.materialId === 'PlantFiber'),
  naturalCropDocument);

const immutable = plantCalculationRecord('PrickleFlower', sampleConfig);
check('Provider 使用的植物计算记录不可变', Object.isFrozen(immutable)
  && Object.isFrozen(immutable.config)
  && Object.isFrozen(immutable.ports)
  && Object.isFrozen(immutable.ports.inputs)
  && Object.isFrozen(immutable.ports.outputs)
  && [...immutable.ports.inputs, ...immutable.ports.outputs].every(Object.isFrozen));

for (const [plantId, label] of [
  ['SaltySticksPlant', '咸蔗'],
  ['TubeWorm', '管虫'],
] as const) {
  const process = processById.get(`p:${plantId}`);
  if (!process) throw new Error(`Missing ${plantId} process fixture`);
  const forcedConfig: PlantConfig = {
    ...DEFAULT_PLANT_CONFIG,
    farmStation: true,
    farmStationFarmingLevel: 5,
  };
  const forcedFarm = calculatePlantBundleForCheck(processIdentity(process), forcedConfig);
  const farmCapabilities = plantCalculationProvider.capabilities?.(
    processIdentity(process),
    { plantId, plant: forcedConfig },
  ) ?? [];
  check(`${label}的旧农业站设置不产生微肥端口或放置能力`,
    !forcedFarm.bundle.visiblePorts.some((port) => port.materialId === 'FarmStationTools')
      && !farmCapabilities.some((capability) => capability.capabilityId === 'farm-station-tending'),
    {
      ports: forcedFarm.bundle.visiblePorts.map((port) => port.materialId),
      capabilities: farmCapabilities.map((capability) => capability.capabilityId),
    });
}

const tubeProcess = processById.get('p:TubeWorm');
if (!tubeProcess) throw new Error('Missing TubeWorm process fixture');
const tubeConfig: PlantConfig = { ...DEFAULT_PLANT_CONFIG, irrigationEls: ['MurkyBrine', 'Brine'] };
const tube = calculatePlantBundleForCheck(processIdentity(tubeProcess), tubeConfig);
const tubeLegacy = plantPorts('TubeWorm', tubeConfig);
check('多灌溉植物保留全部实际端口并拆为互斥配方', tubeLegacy.meta.multiIrrigation
  && tube.bundle.visiblePorts.length === tubeLegacy.inputs.length + tubeLegacy.outputs.length
  && tube.bundle.recipes.length === tubeLegacy.meta.irrigationPorts.length,
{ recipes: tube.bundle.recipes.map((recipe) => recipe.label), ports: tube.bundle.visiblePorts.map((port) => port.materialId) });

const specialProcess = processById.get('p:ColdBreather');
if (!specialProcess) throw new Error('Missing ColdBreather process fixture');
const special = calculatePlantBundleForCheck(processIdentity(specialProcess), { ...DEFAULT_PLANT_CONFIG, wheezewortGasId: 'Hydrogen' });
const specialHeat = special.bundle.visiblePorts.find((port) => port.materialId === 'Heat');
const specialHeatDocument = specialHeat
  ? special.bundle.evidence.projectFormula(specialHeat.solverCoefficient.evidenceKey)
  : undefined;
check('冰息萝卜的固定施肥事实与冷却公式均为原生证据', special.bundle.visiblePorts.length === 2
  && special.bundle.visiblePorts.every((port) => {
    const evidence = special.bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    return evidence.kind === 'direct' || evidence.kind === 'formula';
  })
  && special.bundle.diagnostics.every((item) => item.code !== 'plant-specialized-formula-debt'),
special.bundle.diagnostics);
check('冰息萝卜冷却公式列出气体流量、比热容和降温幅度且不泄漏字段名', !!specialHeatDocument
  && specialHeatDocument.facts.some((item) => item.label.includes('环境气体流量'))
  && specialHeatDocument.facts.some((item) => item.label.includes('比热容'))
  && specialHeatDocument.facts.some((item) => item.label.includes('降温幅度'))
  && specialHeatDocument.facts.every((item) => !item.label.includes('plant.') && !item.label.includes('data.')),
specialHeatDocument);

const forestProcess = processById.get('p:ForestTree');
if (!forestProcess) throw new Error('Missing ForestTree process fixture');
const forestConfig: PlantConfig = {
  ...DEFAULT_PLANT_CONFIG,
  forestTreeBranches: 5,
  pollination: 'mimika',
};
const forest = calculatePlantBundleForCheck(processIdentity(forestProcess), forestConfig);
const forestWood = forest.bundle.visiblePorts.find((port) => port.materialId === 'WoodLog');
const forestMimika = forest.bundle.visiblePorts.find((port) => port.materialId === MIMIKA_TENDING_ID);
const forestWoodDocument = forestWood
  ? forest.bundle.evidence.projectFormula(forestWood.solverCoefficient.evidenceKey)
  : undefined;
const forestMimikaDocument = forestMimika
  ? forest.bundle.evidence.projectFormula(forestMimika.solverCoefficient.evidenceKey)
  : undefined;
check('乔木树木材公式显式拆出分枝数与授粉生长加成', !!forestWoodDocument
  && forestWoodDocument.facts.some((item) => item.label === '当前有效分枝数'
    && item.value.kind === 'quantity' && near(item.value.value, 5))
  && forestWoodDocument.facts.some((item) => item.label === '当前授粉生长加成'
    && item.value.kind === 'quantity' && near(item.value.value, 0.25)),
forestWoodDocument);
check('乔木树拟蛾照料公式按5个分枝目标完整计入', !!forestMimikaDocument
  && forestMimikaDocument.facts.some((item) => item.label === '当前需要照料的目标数'
    && item.value.kind === 'quantity' && near(item.value.value, 5))
  && !forestMimikaDocument.facts.some((item) => item.label.includes('覆盖率')),
forestMimikaDocument);

const vineProcess = processById.get('p:VineMother');
if (!vineProcess) throw new Error('Missing VineMother process fixture');
const vineConfig: PlantConfig = {
  ...DEFAULT_PLANT_CONFIG,
  vineBranches: 12,
  pollination: 'mimika',
  considerSeeds: true,
  farmingLevel: 10,
  considerShell: true,
};
const vine = calculatePlantBundleForCheck(processIdentity(vineProcess), vineConfig);
const vineFruit = vine.bundle.visiblePorts.find((port) => port.materialId === 'VineFruit');
const vineFruitDocument = vineFruit
  ? vine.bundle.evidence.projectFormula(vineFruit.solverCoefficient.evidenceKey)
  : undefined;
check('漫殖藤公式显式拆出12根藤蔓与拟蛾加成', !!vineFruitDocument
  && vineFruitDocument.facts.some((item) => item.label === '当前有效藤蔓数'
    && item.value.kind === 'quantity' && near(item.value.value, 12))
  && vineFruitDocument.facts.some((item) => item.label === '当前授粉生长加成'
    && item.value.kind === 'quantity' && near(item.value.value, 0.25)),
vineFruitDocument);
check('漫殖藤 Provider 同时公开水、漫花果、主干种子、植物外壳和照料端口',
  ['Water', 'VineFruit', 'VineMotherSeed', 'PlantFiber', MIMIKA_TENDING_ID].every((materialId) => (
    vine.bundle.visiblePorts.some((port) => port.materialId === materialId)
  )),
vine.bundle.visiblePorts.map((port) => port.materialId));

const prickleCapabilities = plantCalculationProvider.capabilities?.(sampleIdentity, {
  plantId: 'PrickleFlower',
  plant: DEFAULT_PLANT_CONFIG,
}) ?? [];
check('普通植物的三类照料输入都能由 Provider 能力扫描发现',
  [SWEETLE_TENDING_ID, GRUBGRUB_TENDING_ID, MIMIKA_TENDING_ID].every((materialId) => (
    prickleCapabilities.some((capability) => capability.expose.some((selector) => (
      selector.direction === 'input' && selector.materialId === materialId
    )))
  )),
  prickleCapabilities);

const mimikaProcess = processById.get('p:ButterflyPlant');
if (!mimikaProcess) throw new Error('Missing ButterflyPlant process fixture');
const tendingTargetConfig: PlantConfig = { ...DEFAULT_PLANT_CONFIG, pollination: 'mimika' };
const tendingTarget = calculatePlantBundleForCheck(sampleIdentity, tendingTargetConfig).bundle;
const tendingSupply = calculatePlantBundleForCheck(processIdentity(mimikaProcess), DEFAULT_PLANT_CONFIG).bundle;
for (const [bundle, direction, visits, numerator, rate] of [
  [tendingTarget, 'input', 1, 5n, 1.6666666666666667],
  [tendingSupply, 'output', 10, 50n, 16.666666666666668],
] as const) {
  const port = bundle.visiblePorts.find((candidate) => candidate.materialId === MIMIKA_TENDING_ID && candidate.direction === direction);
  const proof = port && replaySourceQuantity(port.solverCoefficient, bundle.evidence);
  const document = port && bundle.evidence.projectFormula(port.solverCoefficient.evidenceKey);
  check(`照料${direction}公式保留每周期${visits}次原事实与单位转换，公开速率不变`,
    !!proof && compareRational(proof.value, rationalFromIntegers(numerator, 3n)!) === 0
      && proof.provenance.kind === 'native-formula'
      && proof.provenance.sourceIds.includes('plant.source.growth-rule')
      && port?.solverCoefficient.exact.kind === 'quantity' && port.solverCoefficient.exact.value === rate
      && !!document && document.facts.some((item) => item.value.kind === 'quantity'
        && item.value.value === visits && item.value.unit.id === 'tending/cycle/process'
        && bundle.evidence.sourceKind?.(item.sourceId) === 'model-rule'),
    { proof, document });
}
const [targetRecipe] = projectProcessNodeProviderRecipes({
  kind: 'process', processId: 'p:PrickleFlower', plant: tendingTargetConfig,
}, (port) => port.materialId);
const [supplyRecipe] = projectProcessNodeProviderRecipes({
  kind: 'process', processId: 'p:ButterflyPlant', plant: DEFAULT_PLANT_CONFIG,
}, (port) => port.materialId);
check('照料原生投影将两侧带符号源系数完整保留为-5/3与50/3',
  targetRecipe.exactRates?.[MIMIKA_TENDING_ID] != null && supplyRecipe.exactRates?.[MIMIKA_TENDING_ID] != null
    && compareRational(targetRecipe.exactRates[MIMIKA_TENDING_ID], rationalFromIntegers(-5n, 3n)!) === 0
    && compareRational(supplyRecipe.exactRates[MIMIKA_TENDING_ID], rationalFromIntegers(50n, 3n)!) === 0);
const tendingMaterials = new Set([...Object.keys(targetRecipe.rates), ...Object.keys(supplyRecipe.rates)]);
const tendingSolved = solveIntMinMax({
  drivers: [
    { id: 'tending-target', recipes: [{ ...targetRecipe, id: targetRecipe.recipeKey }], discrete: true, fixedCount: 20 },
    { id: 'tending-supply', recipes: [{ ...supplyRecipe, id: supplyRecipe.recipeKey }], discrete: true },
  ],
  boundaries: [...tendingMaterials].filter((material) => material !== MIMIKA_TENDING_ID).map((material) => ({ material })),
});
check('普通照料闭环无需开盈余口，20株需求反推2株并完整验证整数方案',
  tendingSolved.status === 'determined' && tendingSolved.verification?.complete === true
    && tendingSolved.scales.find((scale) => scale.driver === 'tending-supply')?.value === 2
    && tendingSolved.scales.every((scale) => scale.determined),
  tendingSolved);
const mimikaCapabilities = plantCalculationProvider.capabilities?.(processIdentity(mimikaProcess), {
  plantId: 'ButterflyPlant',
  plant: DEFAULT_PLANT_CONFIG,
}) ?? [];
check('拟芽 Provider 同时公开拟种与拟蛾两种产物去向',
  mimikaCapabilities.some((capability) => capability.capabilityId === 'mimika-full-lifecycle'
    && capability.expose.some((selector) => selector.materialId === 'ButterflyPlantSeed')
    && capability.expose.some((selector) => selector.materialId === MIMIKA_TENDING_ID))
  && mimikaCapabilities.some((capability) => capability.capabilityId === 'mimika-live-output'
    && capability.expose.some((selector) => selector.materialId === 'Butterfly')),
  mimikaCapabilities);
check('拟芽 Provider 只公开两种异化虫授粉能力，不公开拟蛾授粉能力',
  mimikaCapabilities.some((capability) => capability.capabilityId === 'sweetle-pollination')
    && mimikaCapabilities.some((capability) => capability.capabilityId === 'grubgrub-pollination')
    && !mimikaCapabilities.some((capability) => capability.capabilityId === 'mimika-pollination'),
  mimikaCapabilities.map((capability) => capability.capabilityId));

check('目录场景覆盖规模充足', evaluatedScenarios >= plantProcesses.length * 6, { evaluatedScenarios, plants: plantProcesses.length });
check('全部已生成植物端口均由原生公式或权威事实解释', formulaPorts + directPorts === totalPorts && unexplainedPorts === 0,
  { totalPorts, formulaPorts, directPorts, unexplainedPorts });
check('植物 Provider 已升级为 native-only 策略', plantCalculationProvider.manifest.maturity === 'native'
  && plantCalculationProvider.manifest.evidencePolicy.mode === 'native-only');

console.log('\n植物 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: plantProcesses.length,
  scenarios: evaluatedScenarios,
  actualPorts: totalPorts,
  nativeFormulaPorts: formulaPorts,
  nativeDirectPorts: directPorts,
  explicitUnexplainedPorts: unexplainedPorts,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n植物 Provider 专项检查全部通过 ✅');
