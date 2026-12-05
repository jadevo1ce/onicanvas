import { nameOf } from '../../data/database';
import { planningMassRate, PLANNING_PRECISION_LABEL } from '../../data/planningPrecision';
import { CRITTERTRAP_PREY, FLYTRAP_PREY } from '../../data/liveCritter';
import {
  DEFAULT_PLANT_CONFIG,
  BUTTERFLY_MATERIAL,
  BUTTERFLY_SEED_MATERIAL,
  MIMIKA_PLANT_ID,
  WHEEZEWORT_ENVIRONMENT_OPTIONS,
  normalizeMimikaLifecycleConfig,
  operationalPlantConfig,
  plantAllowsFarmStation,
  plantAllowsPollination,
  plantAllowsMutation,
  plantPollinatorKeys,
  normalizePlantPollination,
  normalizeOxyCoralLitFraction,
  plantCalculationRecord,
  type PlantCalculationRecord,
  type PlantPort,
  type PlantPortCalculation,
} from '../../data/plantModel';
import {
  FARM_STATION_TOOLS_MATERIAL_ID,
  SPACE_TREE_NECTAR_FEED_ID,
} from '../../data/specialMaterials';
import {
  GRUBGRUB_TENDING_ID,
  MIMIKA_TENDING_ID,
  SWEETLE_TENDING_ID,
} from '../../data/virtualResources';
import {
  add,
  asUnit,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
  round,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import type { PlantConfig } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ExplainedPort,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderCapability,
  type ProviderScenario,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const PLANT_CALCULATION_PROVIDER_ID = 'plant';
// v6 corrects Farm Station eligibility for Sodicane and Tublia plants.
// v7 corrects Saturn Critter Trap crop mass, wild irrigation, and mutation eligibility.
// v8 corrects Mimika Bud/Bonbon Tree mutation eligibility and Bonbon branch effects.
// v9 excludes Mimika pollination from Mimika Bud targets, matching PollinateMonitor.
// v10 models manual harvest and OldAge-based natural drop as distinct event cycles.
// v11 carries ColdWheat cultivation as explicit steady-state kg/cycle facts.
// v11 also retains the original 1 and 10 visits per cycle for plant tending flows.
// v12 normalizes catalog mass rates with an explicit, replayable planning rule.
// v13 models Oxyfern Coral's average sufficient-light share as an explicit setting factor.
export const PLANT_CALCULATION_PROVIDER_VERSION = 14;

export type PlantCalculationProviderConfig = Readonly<{
  plantId: string;
  plant: Readonly<PlantConfig>;
}>;

const SOURCE_GAME = 'plant.source.game-data';
const SOURCE_SETTING = 'plant.source.current-setting';
const SOURCE_RULE = 'plant.source.growth-rule';
const SOURCE_CULTIVATION_CYCLE = 'plant.source.cultivation-cycle';
const SOURCE_PLANNING = 'plant.source.planning-precision';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown, fallback?: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizePlantConfig(value: unknown): PlantConfig {
  const input = isRecord(value) ? value : {};
  const {
    pollinationCoverage: ignoredLegacyPollinationCoverage,
    considerPollinator: ignoredLegacyPollinatorLink,
    ...runtimeInput
  } = input;
  void ignoredLegacyPollinationCoverage;
  void ignoredLegacyPollinatorLink;
  return Object.freeze({
    ...DEFAULT_PLANT_CONFIG,
    ...runtimeInput,
    wild: typeof input.wild === 'boolean' ? input.wild : DEFAULT_PLANT_CONFIG.wild,
    mutation: typeof input.mutation === 'string' || input.mutation === null ? input.mutation : null,
    ...(Array.isArray(input.irrigationEls)
      ? { irrigationEls: Object.freeze(input.irrigationEls.filter((item): item is string => typeof item === 'string')) as string[] }
      : {}),
    ...(finite(input.farmStationFarmingLevel) != null ? { farmStationFarmingLevel: finite(input.farmStationFarmingLevel) } : {}),
    ...(finite(input.farmingLevel) != null ? { farmingLevel: finite(input.farmingLevel) } : {}),
    ...(finite(input.seaTreeBranches) != null ? { seaTreeBranches: finite(input.seaTreeBranches) } : {}),
    ...(finite(input.oxyCoralLitFraction) != null ? { oxyCoralLitFraction: normalizeOxyCoralLitFraction(finite(input.oxyCoralLitFraction)) } : {}),
    ...(finite(input.spaceTreeBranches) != null ? { spaceTreeBranches: finite(input.spaceTreeBranches) } : {}),
    ...(finite(input.spaceTreeLux) != null ? { spaceTreeLux: finite(input.spaceTreeLux) } : {}),
    ...(finite(input.forestTreeBranches) != null ? { forestTreeBranches: finite(input.forestTreeBranches) } : {}),
    ...(finite(input.vineBranches) != null ? { vineBranches: finite(input.vineBranches) } : {}),
    ...(input.harvestMode === 'manual' || input.harvestMode === 'natural' ? { harvestMode: input.harvestMode } : {}),
    ...(input.seaTreeMode === 'harvest' || input.seaTreeMode === 'release' ? { seaTreeMode: input.seaTreeMode } : {}),
    ...(input.vineMode === 'harvest' || input.vineMode === 'drop' ? { vineMode: input.vineMode } : {}),
  } as PlantConfig);
}

export function normalizePlantProviderConfig(raw: unknown): PlantCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Plant Provider requires a plant configuration');
  const catalogProcess = isRecord(raw.process) ? raw.process : undefined;
  const catalogIdentity = catalogProcess && isRecord(catalogProcess.identity) ? catalogProcess.identity : undefined;
  const nodeData = isRecord(raw.nodeData) ? raw.nodeData : undefined;
  const plantId = typeof raw.plantId === 'string'
    ? raw.plantId
    : catalogIdentity && typeof catalogIdentity.entityId === 'string'
      ? catalogIdentity.entityId
      : undefined;
  if (!plantId?.trim()) throw new Error('Plant Provider requires plant identity');
  const normalizedPlant = normalizePlantConfig(raw.plant ?? nodeData?.plant);
  const lifecyclePlant = normalizeMimikaLifecycleConfig(plantId, {
    ...normalizedPlant,
    pollination: normalizePlantPollination(plantId, normalizedPlant.pollination),
  });
  const plant = plantAllowsMutation(plantId)
    ? lifecyclePlant
    : Object.freeze({ ...lifecyclePlant, mutation: null });
  return Object.freeze({ plantId, plant });
}

function registerUnits(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('kg/harvest')) {
    units.register({ id: 'kg/harvest', symbol: 'kg/次收获', dimension: { mass: 1, event: -1 }, scale: 1 });
  }
  if (!units.has('harvest/cycle/process')) {
    units.register({ id: 'harvest/cycle/process', symbol: '次收获/周期·株', dimension: { event: 1, time: -1, instance: -1 }, scale: 1 });
  }
  if (!units.has('kg/application')) {
    units.register({ id: 'kg/application', symbol: 'kg/次施用', dimension: { mass: 1, event: -1 }, scale: 1 });
  }
  if (!units.has('application/cycle/process')) {
    units.register({ id: 'application/cycle/process', symbol: '次施用/周期·株', dimension: { event: 1, time: -1, instance: -1 }, scale: 1 });
  }
  if (!units.has('tending/cycle/process')) {
    // Service visits use the existing virtual-resource ledger: one visit has
    // one kg of bookkeeping weight. The native fact remains visits per cycle.
    units.register({ id: 'tending/cycle/process', symbol: '次/周期·株', dimension: { mass: 1, time: -1, instance: -1 }, scale: 1 });
  }
  if (!units.has('plant-specific-heat')) {
    // g/s·株 × 此单位 × °C -> kDTU/s·株；质量流的规范时间是周期，因此 scale=1/600。
    units.register({
      id: 'plant-specific-heat',
      symbol: 'kDTU/kg·°C',
      dimension: { heat: 1, mass: -1, temperature: -1 },
      scale: 1 / 600,
    });
  }
}

function registerSemantics(session: CalculationSession): void {
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前种植设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '植物稳态生长规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_CULTIVATION_CYCLE, label: '水肥需求的周期账本校准', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_PLANNING, label: PLANNING_PRECISION_LABEL, kind: 'model-rule' });
}

type PortFormulaContext = Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  calculation: PlantPortCalculation;
}>;

function sourceIdFor(source: 'game-data' | 'current-setting' | 'model-rule'): string {
  if (source === 'current-setting') return SOURCE_SETTING;
  if (source === 'model-rule') return SOURCE_RULE;
  return SOURCE_GAME;
}

function buildFormulaEvidence(context: PortFormulaContext): CalculatedQuantity {
  const { session, prefix, label, calculation } = context;
  const bindings: Record<string, CalculationBinding> = {};
  const bind = (suffix: string, factLabel: string, unitId: string, value: number, sourceId: string) => {
    const metricId = `${prefix}.${suffix}`;
    session.registerMetric({ id: metricId, label: factLabel, unitId, kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact' });
    bindings[metricId] = fact(metricId, quantity(value, session.semantics.units.get(unitId)), sourceId);
    return metricId;
  };

  const resultMetricId = `${prefix}.result`;
  const plannedRate = (rawRateGs: number): Expression => {
    const raw = bind('raw-base-rate', '目录原始基础需求', 'g/second/process', rawRateGs, SOURCE_GAME);
    return asUnit(round(asUnit(input(raw), 'kg/cycle/process'),
      nearest(planningMassRate(rawRateGs).roundingDigits, PLANNING_PRECISION_LABEL)), 'g/second/process');
  };
  if (calculation.kind === 'parallel-sum') {
    const componentBindings = calculation.terms.map((term, index) => {
      const component = buildFormulaEvidence({
        session,
        prefix: `${prefix}.component.${index}`,
        label: `${label}组成 ${index + 1}`,
        calculation: term,
      });
      const evidence = session.evidence(component.evidenceKey);
      if (evidence.kind === 'formula') return derived(evidence.trace);
      if (evidence.kind === 'direct') {
        return fact(evidence.metricId, evidence.exact, evidence.sourceId);
      }
      throw new Error(`Plant parallel output component produced ${evidence.kind} evidence`);
    });
    const sumUnit = calculation.terms.some(term => (term.kind === 'direct-rate' && term.unitId === 'kDTU/second/process') || term.kind === 'cooling-rate') ? 'kDTU/second/process' : 'g/second/process';
    session.registerMetric({
      id: resultMetricId,
      label,
      unitId: sumUnit,
      kind: 'result',
    });
    const formulaId = `formula.${resultMetricId}`;
    session.formulas.register({
      id: formulaId,
      metricId: resultMetricId,
      expression: asUnit(add(...componentBindings.map((binding) => input(binding.metricId))), sumUnit),
      outputUnitId: sumUnit,
      displayRounding: nearest(2, '边标签保留两位小数'),
      ruleSourceId: SOURCE_RULE,
    });
    return session.fromTrace(session.engine.evaluateFormula(formulaId, {
      values: Object.fromEntries(componentBindings.map((binding) => [binding.metricId, binding])),
    }));
  }
  if (calculation.kind === 'direct-rate') {
    session.registerMetric({ id: resultMetricId, label, unitId: calculation.unitId, kind: 'result' });
    return session.direct(
      resultMetricId,
      quantity(calculation.rate, session.semantics.units.get(calculation.unitId)),
      sourceIdFor(calculation.source),
    );
  }

  let expression: Expression;
  let outputUnitId: 'g/second/process' | 'kDTU/second/process' = 'g/second/process';
  if (calculation.kind === 'harvest-output') {
    const amount = bind(
      'base-amount',
      calculation.baseAmountSource === 'current-setting' ? '当前每次收获账本量' : '每次收获的基础账本量',
      'kg/harvest',
      calculation.baseAmountPerHarvestKg,
      calculation.baseAmountSource === 'current-setting' ? SOURCE_SETTING : SOURCE_GAME,
    );
    const perHarvestMultiplier = bind('per-harvest-multiplier', '当前单次收获倍率', 'scalar', calculation.perHarvestMultiplier, SOURCE_SETTING);
    const baseFrequency = bind('base-harvest-frequency', '基础收获频率', 'harvest/cycle/process', calculation.baseHarvestsPerCycle, SOURCE_GAME);
    const productive = bind('productive-fraction', '实际生长株占比', 'scalar', calculation.productiveFraction, SOURCE_SETTING);
    const baseGrowth = bind('base-growth-multiplier', '基础生长倍率', 'scalar', calculation.baseGrowthMultiplier, SOURCE_GAME);
    const farmStation = bind('farm-station-growth-bonus', '农夫之触生长加成', 'scalar', calculation.farmStationGrowthBonus, SOURCE_SETTING);
    const pollination = bind('pollination-growth-bonus', '当前授粉生长加成', 'scalar', calculation.pollinationGrowthBonus, SOURCE_SETTING);
    const wild = bind('wild-growth-multiplier', '野生生长倍率', 'scalar', calculation.wildGrowthMultiplier, SOURCE_SETTING);
    const maturity = bind('maturity-time-multiplier', '成熟时间倍率', 'scalar', calculation.maturityTimeMultiplier, SOURCE_SETTING);
    expression = asUnit(divide(
      multiply(
        input(amount),
        input(perHarvestMultiplier),
        input(baseFrequency),
        input(productive),
        add(input(baseGrowth), input(farmStation), input(pollination)),
        input(wild),
      ),
      input(maturity),
    ), 'g/second/process');
  } else if (calculation.kind === 'cultivation-input') {
    const hasCycleAmount = calculation.baseAmountPerCycleKg != null;
    const baseRate = calculation.rawBaseRateGs != null ? undefined : hasCycleAmount
      ? bind('base-cycle-amount', '每株基础周期用量', 'kg/cycle/process', calculation.baseAmountPerCycleKg!,
        calculation.baseAmountSource === 'model-rule' ? SOURCE_CULTIVATION_CYCLE
          : sourceIdFor(calculation.baseAmountSource ?? 'game-data'))
      : bind('base-rate', '人工种植基础需求', 'g/second/process', calculation.baseRateGs, SOURCE_GAME);
    const fertilizer = bind('fertilizer-multiplier', '当前水肥消耗倍率', 'scalar', calculation.fertilizerMultiplier, SOURCE_SETTING);
    const productive = bind('productive-fraction', '实际生长株占比', 'scalar', calculation.productiveFraction, SOURCE_SETTING);
    const demand = multiply(calculation.rawBaseRateGs != null ? plannedRate(calculation.rawBaseRateGs)
      : input(baseRate!), input(fertilizer), input(productive));
    expression = hasCycleAmount ? asUnit(demand, 'g/second/process') : demand;
  } else if (calculation.kind === 'environment-input') {
    const environment = bind('environment-multiplier', '当前环境消耗倍率', 'scalar', calculation.environmentMultiplier, SOURCE_SETTING);
    const productive = bind('productive-fraction', '实际生长株占比', 'scalar', calculation.productiveFraction, SOURCE_SETTING);
    expression = multiply(plannedRate(calculation.rawBaseRateGs), input(environment), input(productive));
  } else if (calculation.kind === 'farm-station-input') {
    const amount = bind('application-amount', '每次施用微肥质量', 'kg/application', calculation.massPerApplicationKg, SOURCE_GAME);
    const baseFrequency = bind('base-application-frequency', '基础施用频率', 'application/cycle/process', calculation.baseApplicationsPerCycle, SOURCE_GAME);
    const duration = bind('duration-multiplier', '农夫之触持续时间倍率', 'scalar', calculation.durationMultiplier, SOURCE_SETTING);
    const targetCount = bind('target-count', '当前接受农夫之触的目标数', 'scalar', calculation.targetCount ?? 1, SOURCE_SETTING);
    expression = asUnit(divide(multiply(input(amount), input(baseFrequency), input(targetCount)), input(duration)), 'g/second/process');
  } else if (calculation.kind === 'pollination-service') {
    const hasCycleVisits = calculation.fullCoverageVisitsPerCycle != null;
    const fullCoverage = hasCycleVisits
      ? bind('full-coverage-visits', '单个目标每周期需要的照料次数', 'tending/cycle/process', calculation.fullCoverageVisitsPerCycle!, SOURCE_RULE)
      : bind('full-coverage-rate', '单个目标完全覆盖时的照料次数', 'g/second/process', calculation.fullCoverageRate, SOURCE_RULE);
    const targetCount = bind('target-count', '当前需要照料的目标数', 'scalar', calculation.targetCount ?? 1, SOURCE_SETTING);
    // Convert before scaling, preserving the public floating-point operation
    // order while replaying the original cycle fact with exact declared units.
    expression = multiply(hasCycleVisits ? asUnit(input(fullCoverage), 'g/second/process') : input(fullCoverage), input(targetCount));
  } else if (calculation.kind === 'tending-output') {
    const visits = bind('visits-per-cycle', '每株每周期提供的照料次数', 'tending/cycle/process', calculation.visitsPerCycle, SOURCE_RULE);
    expression = asUnit(input(visits), 'g/second/process');
  } else if (calculation.kind === 'branch-harvest-output') {
    const amount = bind('branch-amount', calculation.amountLabel, 'kg/harvest', calculation.amountPerBranchKg, SOURCE_GAME);
    const baseFrequency = bind(
      'base-branch-frequency',
      '单根分枝基础成熟频率',
      'harvest/cycle/process',
      calculation.baseBranchEventsPerCycle,
      SOURCE_GAME,
    );
    const branchCount = bind('branch-count', calculation.branchCountLabel, 'scalar', calculation.branchCount, SOURCE_SETTING);
    const baseGrowth = bind('base-growth-multiplier', '基础生长倍率', 'scalar', calculation.baseGrowthMultiplier, SOURCE_GAME);
    const farmStation = bind('farm-station-growth-bonus', '农夫之触生长加成', 'scalar', calculation.farmStationGrowthBonus, SOURCE_SETTING);
    const pollination = bind('pollination-growth-bonus', '当前授粉生长加成', 'scalar', calculation.pollinationGrowthBonus, SOURCE_SETTING);
    const wild = bind('wild-growth-multiplier', '野生生长倍率', 'scalar', calculation.wildGrowthMultiplier, SOURCE_SETTING);
    expression = asUnit(multiply(
      input(amount),
      input(baseFrequency),
      input(branchCount),
      add(input(baseGrowth), input(farmStation), input(pollination)),
      input(wild),
    ), 'g/second/process');
  } else if (calculation.kind === 'scaled-rate') {
    outputUnitId = calculation.unitId;
    const baseRate = bind(
      'base-rate',
      calculation.baseRateLabel,
      calculation.unitId,
      calculation.baseRate,
      sourceIdFor(calculation.baseRateSource),
    );
    const factors = calculation.factors.map((factor, index) => bind(
      `factor-${index}`,
      factor.label,
      'scalar',
      factor.value,
      sourceIdFor(factor.source),
    ));
    expression = multiply(input(baseRate), ...factors.map(input));
  } else if (calculation.kind === 'event-rate') {
    const amount = bind(
      'event-amount',
      calculation.amountLabel,
      'kg/harvest',
      calculation.amountPerEventKg,
      sourceIdFor(calculation.amountSource),
    );
    const frequency = bind(
      'event-frequency',
      calculation.frequencyLabel,
      'harvest/cycle/process',
      calculation.eventsPerCycle,
      sourceIdFor(calculation.frequencySource),
    );
    expression = asUnit(multiply(input(amount), input(frequency)), 'g/second/process');
  } else {
    outputUnitId = 'kDTU/second/process';
    const gasFlow = bind('gas-flow', calculation.gasLabel, 'g/second/process', calculation.gasFlowGs, SOURCE_SETTING);
    const heatCapacity = bind('specific-heat', '当前气体比热容', 'plant-specific-heat', calculation.specificHeatCapacity, SOURCE_GAME);
    const temperatureDrop = bind('temperature-drop', '每次循环的降温幅度', 'celsius', calculation.temperatureDropC, SOURCE_GAME);
    expression = asUnit(multiply(input(gasFlow), input(heatCapacity), input(temperatureDrop)), outputUnitId);
  }

  const formulaId = `formula.${prefix}.result`;
  session.registerMetric({ id: resultMetricId, label, unitId: outputUnitId, kind: 'result' });
  session.formulas.register({
    id: formulaId,
    metricId: resultMetricId,
    expression,
    outputUnitId,
    displayRounding: nearest(2, '边标签保留两位小数'),
    ruleSourceId: (calculation.kind === 'cultivation-input' && calculation.rawBaseRateGs != null)
      || calculation.kind === 'environment-input' ? SOURCE_PLANNING : SOURCE_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(formulaId, { values: bindings }));
}

function portUnitId(port: PlantPort): string {
  return port.materialId === 'Heat' ? 'kDTU/second/process' : 'g/second/process';
}

function assertPortParity(port: PlantPort, quantityValue: CalculatedQuantity, session: CalculationSession): void {
  const unit = session.semantics.units.get(portUnitId(port));
  const expected = quantity(port.rate, unit);
  if (quantityValue.exact.kind !== 'quantity' || !quantitiesNear(quantityValue.exact, expected)) {
    throw new Error('Plant Provider output no longer matches the canvas plant model');
  }
}

function evaluatePlantProvider(
  context: ProcessCalculationContext<PlantCalculationProviderConfig>,
): ProcessCalculationBundle {
  const config = context.config;
  if (context.identity.entityId !== config.plantId) {
    throw new Error('Plant Provider identity does not match the selected plant');
  }
  const calculation = plantCalculationRecord(config.plantId, config.plant as PlantConfig);
  const session = new CalculationSession(PLANT_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: PLANT_CALCULATION_PROVIDER_ID,
    providerVersion: PLANT_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: PLANT_CALCULATION_PROVIDER_ID,
      providerVersion: PLANT_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: calculation.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: config,
    session,
  });

  const sourcePorts = [
    ...calculation.ports.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...calculation.ports.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const explainedBySource = new Map<PlantPort, ExplainedPort>();
  let formulaCount = 0;
  let directCount = 0;
  for (const { port, index, direction } of sourcePorts) {
    const materialLabel = nameOf(port.materialId);
    const action = direction === 'input' ? '每株需求' : '每株产出';
    const label = `${materialLabel}${action}`;
    const prefix = `plant.port.${direction}.${index}`;
    const solverCoefficient = buildFormulaEvidence({
      session,
      prefix,
      label: `${materialLabel}基础账本速率`,
      calculation: port.calculation,
    });
    const solverEvidence = session.evidence(solverCoefficient.evidenceKey);
    if (solverEvidence.kind === 'formula') formulaCount += 1;
    else if (solverEvidence.kind === 'direct') directCount += 1;
    else throw new Error(`Plant native-only port produced ${solverEvidence.kind} evidence`);
    assertPortParity(port, solverCoefficient, session);
    builder.metric(solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${prefix}.player`,
      label,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const explained = createExplainedPort({
      portKey: `plant/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      role: port.materialId === 'Heat' ? 'heat' : 'material',
      playerValue,
      solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel),
      },
      session,
    });
    explainedBySource.set(port, explained);
    builder.visiblePort(explained);
  }

  const recipeBase = 'plant-current-config';
  const { meta } = calculation.ports;
  if (meta.multiIrrigation) {
    meta.irrigationPorts.forEach(({ el, inPort }, index) => {
      const ports = [inPort, ...meta.sharedInputs, ...meta.sharedOutputs]
        .map((port) => explainedBySource.get(port))
        .filter((port): port is ExplainedPort => !!port);
      builder.recipe(`${recipeBase}/irrigation/${index}`, `${context.identity.entityName} · 使用${nameOf(el)}灌溉`, ports);
    });
  } else {
    builder.recipe(recipeBase, context.identity.entityName, [...explainedBySource.values()]);
  }

  builder.diagnostic({
    level: 'info',
    code: 'plant-port-evidence-summary',
    message: `当前账本 ${sourcePorts.length} 个端口：${formulaCount} 个原生公式，${directCount} 个权威事实。`,
  });
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  plantId: string,
  plant: PlantConfig,
): ProviderScenario<PlantCalculationProviderConfig> {
  return Object.freeze({ scenarioId, label, config: Object.freeze({ plantId, plant: Object.freeze(plant) }) });
}

function requestedPlantConfig(baseConfig?: unknown): PlantConfig {
  if (!isRecord(baseConfig)) return DEFAULT_PLANT_CONFIG;
  try {
    return normalizePlantProviderConfig(baseConfig).plant as PlantConfig;
  } catch {
    return DEFAULT_PLANT_CONFIG;
  }
}

/**
 * Adds the minimum prerequisites that make a crop-producing plant operational.
 * Capability witnesses are executable placement configs, not isolated patches:
 * carnivorous plants need prey and sweat corn needs an active pollinator.
 */
function productivePlantCapabilityConfig(
  plantId: string,
  baseConfig: unknown,
  patch: Partial<PlantConfig>,
): PlantConfig {
  const requested = requestedPlantConfig(baseConfig);
  return operationalPlantConfig(plantId, {
    ...DEFAULT_PLANT_CONFIG,
    ...requested,
    wild: false,
    output: 'crop',
    harvestMode: 'manual',
    ...patch,
  });
}

function providerCapabilities(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderCapability<PlantCalculationProviderConfig>[] {
  const plantId = identity.entityId;
  const outputCapability = (
    capabilityId: string,
    label: string,
    plant: PlantConfig,
    materialId: string,
  ): ProviderCapability<PlantCalculationProviderConfig> | undefined => {
    const outputs = plantCalculationRecord(plantId, plant).ports.outputs;
    const outputIndex = outputs.map((port) => port.materialId).lastIndexOf(materialId);
    if (outputIndex < 0) return undefined;
    return Object.freeze({
      capabilityId,
      label,
      visibility: 'advanced',
      config: Object.freeze({
        plantId,
        plant,
      }),
      expose: Object.freeze([{
        direction: 'output' as const,
        materialId,
        portKey: `plant/output/${materialId}/material/${outputIndex}`,
      }]),
    });
  };

  const inputCapability = (
    capabilityId: string,
    label: string,
    plant: PlantConfig,
    materialId: string,
  ): ProviderCapability<PlantCalculationProviderConfig> | undefined => {
    const inputs = plantCalculationRecord(plantId, plant).ports.inputs;
    const inputIndex = inputs.map((port) => port.materialId).lastIndexOf(materialId);
    if (inputIndex < 0) return undefined;
    return Object.freeze({
      capabilityId,
      label,
      visibility: 'advanced',
      config: Object.freeze({
        plantId,
        plant,
      }),
      expose: Object.freeze([{
        direction: 'input' as const,
        materialId,
        portKey: `plant/input/${materialId}/material/${inputIndex}`,
      }]),
    });
  };

  const capabilities: ProviderCapability<PlantCalculationProviderConfig>[] = [];
  if (plantAllowsMutation(plantId)) {
    // Bonbon mutations are copied from the trunk to branches. Bonus crops only
    // fire on branch Wood harvests, and rottenHeaps requires exact darkness.
    const mutationBase = plantId === 'SpaceTree'
      ? { spaceTreeMode: 'wood' as const, spaceTreeBranches: 5 }
      : {};
    const rotten = outputCapability(
      'mutation-rotten-heaps',
      '旺盛变异',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        ...mutationBase,
        mutation: 'rottenHeaps',
        ...(plantId === 'SpaceTree' ? { spaceTreeLux: 0 } : {}),
      })),
      'RotPile',
    );
    const lice = outputCapability(
      'mutation-bonus-lice',
      '多虱变异',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        ...mutationBase,
        mutation: 'bonusLice',
        ...(plantId === 'SpaceTree' ? { spaceTreeLux: 300 } : {}),
      })),
      'BasicPlantFood',
    );
    if (rotten) capabilities.push(rotten);
    if (lice) capabilities.push(lice);
  }

  // 糖心树的农夫之触只在木材模式有效，和它的两种特殊产出一起作为
  // 独立能力公开；普通农夫之触保持“一种操作、一份见证配置”。
  if (plantId !== 'SpaceTree' && plantAllowsFarmStation(plantId)) {
    const farmStation = inputCapability(
      'farm-station-tending',
      '农夫之触',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        mutation: null,
        farmStation: true,
        farmStationFarmingLevel: 5,
      })),
      'FarmStationTools',
    );
    if (farmStation) capabilities.push(farmStation);
  }

  // 合法照料都通过普通虚拟资源端口公开；食肉植物会同时补稳定默认猎物，
  // 因此“捕食 + 授粉”仍是同一植物节点内可原子放置的完整配置。
  if (plantAllowsPollination(plantId)) {
    const tendingByPollinator = {
      sweetle: [SWEETLE_TENDING_ID, '甜素甲虫照料'],
      grubgrub: [GRUBGRUB_TENDING_ID, '虫果果虫照料'],
      mimika: [MIMIKA_TENDING_ID, '拟蛾照料'],
    } as const;
    for (const pollinationKey of plantPollinatorKeys(plantId)) {
      const [materialId, label] = tendingByPollinator[pollinationKey];
      const pollination = inputCapability(
        `${pollinationKey}-pollination`,
        label,
        Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
          mutation: null,
          pollination: pollinationKey,
        })),
        materialId,
      );
      if (pollination) capabilities.push(pollination);
    }
  }

  const carnivorePrey = plantId === 'FlyTrapPlant'
    ? FLYTRAP_PREY
    : plantId === 'CritterTrapPlant'
      ? CRITTERTRAP_PREY
      : [];
  for (const prey of carnivorePrey) {
    const preyInput = inputCapability(
      `carnivore-prey-${prey.entityId}`,
      `捕食${prey.name}`,
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        mutation: null,
        prey: prey.entityId,
      })),
      prey.liveId,
    );
    if (preyInput) capabilities.push(preyInput);
  }

  if (plantId === MIMIKA_PLANT_ID) {
    const lifecyclePlant = Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
      mimikaOutput: 'seed',
      provideTending: true,
    }));
    const lifecycleOutputs = plantCalculationRecord(plantId, lifecyclePlant).ports.outputs;
    const lifecycleExpose = lifecycleOutputs.flatMap((port, outputIndex) => (
      port.materialId === BUTTERFLY_SEED_MATERIAL || port.materialId === MIMIKA_TENDING_ID
        ? [{
            direction: 'output' as const,
            materialId: port.materialId,
            portKey: `plant/output/${port.materialId}/material/${outputIndex}`,
          }]
        : []
    ));
    if (lifecycleExpose.length > 0) {
      capabilities.push(Object.freeze({
        capabilityId: 'mimika-full-lifecycle',
        label: '输出拟种并提供拟蛾照料',
        visibility: 'advanced',
        config: Object.freeze({ plantId, plant: lifecyclePlant }),
        expose: Object.freeze(lifecycleExpose),
      }));
    }
    const live = outputCapability(
      'mimika-live-output',
      '输出拟蛾',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        mimikaOutput: 'live',
        provideTending: true,
      })),
      BUTTERFLY_MATERIAL,
    );
    if (live) capabilities.push(live);
  }

  // “考虑种子/外壳”只公开真正由该设置新增的端口。冰霜小麦等植物
  // 的主作物本身就是种子，不能因此再出现一张重复能力卡。
  const harvestBase = Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
    mutation: null,
    harvestMode: 'manual',
    considerSeeds: false,
    considerShell: false,
    ...(plantId === 'SeaTree' ? { seaTreeMode: 'harvest' as const } : {}),
  }));
  const harvestExtras = Object.freeze({
    ...harvestBase,
    considerSeeds: true,
    farmingLevel: 10,
    considerShell: true,
  });
  const baseOutputCounts = new Map<string, number>();
  for (const port of plantCalculationRecord(plantId, harvestBase).ports.outputs) {
    baseOutputCounts.set(port.materialId, (baseOutputCounts.get(port.materialId) ?? 0) + 1);
  }
  const extraSelectors = plantCalculationRecord(plantId, harvestExtras).ports.outputs
    .flatMap((port, outputIndex) => {
      const baseCount = baseOutputCounts.get(port.materialId) ?? 0;
      if (baseCount > 0) {
        baseOutputCounts.set(port.materialId, baseCount - 1);
        return [];
      }
      return [{
        direction: 'output' as const,
        materialId: port.materialId,
        portKey: `plant/output/${port.materialId}/material/${outputIndex}`,
      }];
    });
  if (extraSelectors.length > 0) {
    capabilities.push(Object.freeze({
      capabilityId: 'harvest-seeds-and-shells',
      label: '种子与植物外壳',
      visibility: 'advanced',
      config: Object.freeze({ plantId, plant: harvestExtras }),
      expose: Object.freeze(extraSelectors),
    }));
  }

  if (plantId === 'SpaceTree') {
    const tendedWood = inputCapability(
      'space-tree-wood-farm-station',
      '糖心木材·农夫之触',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        farmStation: true,
        farmStationFarmingLevel: 5,
        spaceTreeMode: 'wood',
        spaceTreeBranches: 5,
        spaceTreeLux: 300,
      })),
      FARM_STATION_TOOLS_MATERIAL_ID,
    );
    const seal = outputCapability(
      'space-tree-seal-feeding',
      '糖心树直饮',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        farmStation: false,
        spaceTreeMode: 'seal',
        spaceTreeBranches: 5,
        spaceTreeLux: 10000,
      })),
      SPACE_TREE_NECTAR_FEED_ID,
    );
    const wood = outputCapability(
      'space-tree-wood-production',
      '糖心木材',
      Object.freeze(productivePlantCapabilityConfig(plantId, baseConfig, {
        farmStation: false,
        spaceTreeMode: 'wood',
        spaceTreeBranches: 5,
        spaceTreeLux: 300,
      })),
      'WoodLog',
    );
    if (tendedWood) capabilities.push(tendedWood);
    if (seal) capabilities.push(seal);
    if (wood) capabilities.push(wood);
  }

  return Object.freeze(capabilities);
}

function providerScenarios(identity: ProcessIdentity, baseConfig?: unknown): readonly ProviderScenario<PlantCalculationProviderConfig>[] {
  const requested = requestedPlantConfig(baseConfig);
  const plantId = identity.entityId;
  const base: PlantConfig = { ...DEFAULT_PLANT_CONFIG, ...requested };
  const productive = productivePlantCapabilityConfig(plantId, baseConfig, {});
  const farmStation = productivePlantCapabilityConfig(plantId, baseConfig, {
    mutation: null,
    farmStation: true,
    farmStationFarmingLevel: 5,
    ...(plantId === 'SpaceTree'
      ? { spaceTreeMode: 'wood' as const, spaceTreeBranches: 5, spaceTreeLux: 300 }
      : {}),
  });
  const growthOutput = productivePlantCapabilityConfig(plantId, baseConfig, {
    mutation: null,
    output: 'growth',
  });
  const scenarios: ProviderScenario<PlantCalculationProviderConfig>[] = [
    scenario('current', '当前设置', plantId, base),
    scenario('wild', '野生', plantId, { ...productive, wild: true, farmStation: false }),
    scenario('farm-station', '农夫之触', plantId, farmStation),
  ];
  if (plantAllowsMutation(plantId)) scenarios.push(scenario('yield-mutation', '富饶变异', plantId, {
      ...productive,
      mutation: 'loadedWithFruit',
      ...(plantId === 'SpaceTree'
        ? { spaceTreeMode: 'wood' as const, spaceTreeBranches: 5, spaceTreeLux: 500 }
        : {}),
    }));
  scenarios.push(scenario('harvest-extras', '种子与植物外壳', plantId, {
      ...productive,
      mutation: null,
      output: 'crop',
      considerSeeds: true,
      farmingLevel: 10,
      considerShell: true,
    }));
  if (plantCalculationRecord(plantId, growthOutput).ports.outputs.some((port) => port.materialId === plantId)) {
    scenarios.push(scenario('growth-output', '生长度输出', plantId, growthOutput));
  }
  for (const capability of providerCapabilities(identity, baseConfig)) {
    scenarios.push(Object.freeze({
      scenarioId: `capability-${capability.capabilityId}`,
      label: capability.label,
      config: capability.config,
    }));
  }
  const irrigationOptions = plantCalculationRecord(plantId, base).ports.meta.irrigationOptions;
  if (irrigationOptions.length > 1) {
    irrigationOptions.forEach((materialId) => scenarios.push(scenario(
      `irrigation-${materialId}`,
      `使用${nameOf(materialId)}灌溉`,
      plantId,
      { ...base, irrigationEls: [materialId] },
    )));
  }
  if (plantPollinatorKeys(plantId).includes('mimika')) {
    scenarios.push(scenario('pollinated', '拟蛾完整授粉', plantId, {
      ...productive,
      pollination: 'mimika',
    }));
  }
  if (plantId === 'ForestTree') {
    scenarios.push(scenario('forest-two-branches', '两根乔木树分枝', plantId, { ...base, forestTreeBranches: 2 }));
  } else if (plantId === 'VineMother') {
    scenarios.push(
      scenario('vine-twelve-branches', '十二根漫殖藤', plantId, { ...base, vineBranches: 12 }),
      scenario('vine-zero-branches', '没有有效藤蔓', plantId, { ...base, vineBranches: 0 }),
      scenario('natural-drop', '漫花果自然掉落', plantId, { ...base, vineMode: 'drop' }),
      scenario('wild-natural-drop', '野生漫花果自然掉落', plantId, { ...base, wild: true, farmStation: false, vineMode: 'drop' }),
    );
  } else if (plantId === 'SeaTree') {
    scenarios.push(
      scenario('sea-two-branches', '两根塔藻枝杈', plantId, { ...base, seaTreeBranches: 2 }),
      scenario('natural-release', '藻蝌蚪自然释放', plantId, { ...base, seaTreeMode: 'release' }),
      scenario('wild-natural-release', '野生塔藻自然释放', plantId, { ...base, wild: true, farmStation: false, seaTreeMode: 'release' }),
    );
  } else if (plantId === 'OxyCoral') {
    scenarios.push(
      scenario('partial-light-cycle', '周期内部分时间光照充足', plantId, { ...base, oxyCoralLit: true, oxyCoralLitFraction: 0.4 }),
      scenario('below-light-threshold', '光照不足', plantId, { ...base, oxyCoralLit: false }),
    );
  } else if (plantId === 'ColdBreather') {
    WHEEZEWORT_ENVIRONMENT_OPTIONS.forEach((materialId) => scenarios.push(scenario(
      `cooling-${materialId}`,
      `冷却${nameOf(materialId)}`,
      plantId,
      { ...base, wheezewortGasId: materialId },
    )));
  } else if (plantId === 'SpaceTree') {
    scenarios.push(
      scenario('seal-feeding', '喂养栓角海豹', plantId, { ...base, spaceTreeMode: 'seal' }),
      scenario('wood-production', '糖心木材', plantId, { ...base, spaceTreeMode: 'wood', spaceTreeLux: 300 }),
      scenario('partial-light', '半光照花蜜', plantId, { ...base, spaceTreeMode: 'nectar', spaceTreeLux: 5000 }),
      scenario('below-light-threshold', '低于启停光照', plantId, { ...base, spaceTreeMode: 'nectar', spaceTreeLux: 299 }),
      scenario('two-branches', '两根糖心树枝杈', plantId, { ...base, spaceTreeMode: 'nectar', spaceTreeBranches: 2 }),
    );
  } else if (plantId === 'FlyTrapPlant') {
    scenarios.push(...FLYTRAP_PREY.map((prey) => scenario(
      `flying-prey-${prey.entityId}`,
      `捕食${prey.name}`,
      plantId,
      { ...base, prey: prey.entityId },
    )));
    scenarios.push(
      scenario('flying-prey-wild', '野生植株捕食蚋虱', plantId, { ...base, wild: true, farmStation: false, prey: 'Mosquito' }),
      scenario('flying-prey-farm-station', '农夫之触植株捕食蚋虱', plantId, { ...base, wild: false, farmStation: true, farmStationFarmingLevel: 5, prey: 'Mosquito' }),
      scenario('flying-prey-mutated', '变异植株捕食蚋虱', plantId, { ...base, wild: false, mutation: 'loadedWithFruit', prey: 'Mosquito' }),
      scenario('flying-prey-harvest-extras', '捕食蚋虱并计算种子', plantId, { ...base, prey: 'Mosquito', considerSeeds: true, farmingLevel: 10 }),
    );
  } else if (plantId === 'CritterTrapPlant') {
    scenarios.push(...CRITTERTRAP_PREY.map((prey) => scenario(
      `land-prey-${prey.entityId}`,
      `捕食${prey.name}`,
      plantId,
      { ...base, prey: prey.entityId },
    )));
    scenarios.push(
      scenario('land-prey-wild', '野生植株捕食哈奇', plantId, { ...base, wild: true, farmStation: false, prey: 'Hatch' }),
      scenario('land-prey-farm-station', '农夫之触植株捕食哈奇', plantId, { ...base, wild: false, farmStation: true, farmStationFarmingLevel: 5, prey: 'Hatch' }),
      scenario('land-prey-grubgrub', '虫果果虫照料植株捕食哈奇', plantId, { ...base, wild: false, pollination: 'grubgrub', prey: 'Hatch' }),
    );
  }
  return Object.freeze(scenarios);
}

export const plantCalculationProvider: CalculationProvider<PlantCalculationProviderConfig> = Object.freeze({
  id: PLANT_CALCULATION_PROVIDER_ID,
  version: PLANT_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '植物生长与收获',
    owner: 'calculation-provider/plant',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizePlantProviderConfig,
  evaluate: evaluatePlantProvider,
  scenarios: providerScenarios,
  capabilities: providerCapabilities,
});

export function calculatePlantBundleForCheck(
  identity: ProcessIdentity,
  config: PlantConfig,
): Readonly<{ calculation: PlantCalculationRecord; bundle: ProcessCalculationBundle }> {
  const normalized = normalizePlantProviderConfig({ plantId: identity.entityId, plant: config });
  return Object.freeze({
    calculation: plantCalculationRecord(normalized.plantId, normalized.plant as PlantConfig),
    bundle: evaluatePlantProvider({
      identity,
      config: normalized,
      gameDataVersion: 'builtin',
      activeRecipeIds: [identity.processId],
    }),
  });
}
