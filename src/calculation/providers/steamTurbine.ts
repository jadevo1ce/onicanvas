import {
  STEAM_TURBINE,
  normalizeSteamTurbineNodeConfig,
  specificHeatCapacityOf,
  steamTurbineNodePorts,
} from '../../data/heatModel';
import {
  GENERATOR_TUNE_BASE_DURATION_CYCLES,
  GENERATOR_TUNE_BASE_INSTALL_SECONDS,
  GENERATOR_TUNE_DURATION_PER_MACHINERY,
  GENERATOR_TUNE_POWER_MULTIPLIER,
  LIT_WORK_SPEED_BONUS,
  MACHINERY_WORK_SPEED_PER_POINT,
  normalizeGeneratorTuneConfig,
  POWER_STATION_TOOLS_MATERIAL_ID,
  tunedGeneratorPowerW,
} from '../../data/generatorTuneModel';
import {
  add,
  asUnit,
  conditional,
  constant,
  derived,
  divide,
  fact,
  input,
  maximum,
  minimum,
  multiply,
  quantitiesNear,
  quantity,
  subtract,
  type CalculationBinding,
  type ConditionBinding,
  type Expression,
} from '../../explain/core';
import type { GeneratorTuneConfig, SteamTurbineNodeConfig } from '../../types';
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
import { buildGeneratorTuneMaintenancePort } from './generatorTune';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const STEAM_TURBINE_CALCULATION_PROVIDER_ID = 'steam-turbine';
export const STEAM_TURBINE_CALCULATION_PROVIDER_VERSION = 2;

type SteamTurbineProviderConfig = Readonly<{
  steamTurbine: Required<SteamTurbineNodeConfig>;
  generatorTune: ReturnType<typeof normalizeGeneratorTuneConfig>;
}>;

const SOURCE_GAME = 'steam-turbine.source.game-data';
const SOURCE_SETTING = 'steam-turbine.source.current-setting';
const SOURCE_RULE = 'steam-turbine.source.thermal-rule';
const SOURCE_TUNE_RULE = 'steam-turbine.source.generator-tune-rule';
const CONDITION_ACTIVE = 'steam-turbine.condition.active';
const CONDITION_SINGLE_INLET = 'steam-turbine.condition.single-inlet';
const CONDITION_TUNED = 'steam-turbine.condition.tuned';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function nestedConfig(raw: Record<string, unknown>, key: string): Record<string, unknown> {
  if (isRecord(raw[key])) return raw[key] as Record<string, unknown>;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData[key])) return raw.nodeData[key] as Record<string, unknown>;
  return {};
}

function normalizeConfig(raw: unknown): SteamTurbineProviderConfig {
  if (!isRecord(raw)) throw new Error('Steam Turbine Provider requires an object config');
  return Object.freeze({
    steamTurbine: Object.freeze(normalizeSteamTurbineNodeConfig(
      nestedConfig(raw, 'steamTurbine') as SteamTurbineNodeConfig,
    )),
    generatorTune: Object.freeze(normalizeGeneratorTuneConfig(
      nestedConfig(raw, 'generatorTune') as GeneratorTuneConfig,
    )),
  });
}

function registerUnits(session: CalculationSession): void {
  const register = (id: string, symbol: string, dimension: Record<string, number>, scale: number) => {
    if (!session.semantics.units.has(id)) session.semantics.units.register({ id, symbol, dimension, scale });
  };
  // g/s uses the global canonical cycle scale. These two scales preserve the
  // physical kg/s <-> g/s conversion while keeping the existing heat-ledger
  // canonical unit (kDTU/s) unchanged.
  register('steam-turbine/kg/second/process', 'kg/s·台', { mass: 1, time: -1, instance: -1 }, 600);
  register('steam-turbine/kDTU/kg/celsius', 'kDTU/(kg·°C)', { heat: 1, mass: -1, temperature: -1 }, 1 / 600);
}

function evaluateSteamTurbine(
  context: ProcessCalculationContext<SteamTurbineProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== STEAM_TURBINE.id) {
    throw new Error('Steam Turbine Provider identity does not match SteamTurbine2');
  }
  const model = steamTurbineNodePorts(context.config.steamTurbine);
  const stats = model.meta.turbine;
  const session = new CalculationSession(STEAM_TURBINE_CALCULATION_PROVIDER_ID);
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '蒸汽涡轮热力规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_TUNE_RULE, label: '发电机调校规则', kind: 'model-rule' });
  session.registerCondition({ id: CONDITION_ACTIVE, label: '蒸汽温度达到 125°C 且存在蒸汽流量' });
  session.registerCondition({ id: CONDITION_SINGLE_INLET, label: '仅开启一个进气口' });
  session.registerCondition({ id: CONDITION_TUNED, label: '工程师调校已启用' });
  const conditions: Readonly<Record<string, ConditionBinding>> = Object.freeze({
    [CONDITION_ACTIVE]: Object.freeze({ id: CONDITION_ACTIVE, value: stats.active, sourceId: SOURCE_SETTING }),
    [CONDITION_SINGLE_INLET]: Object.freeze({
      id: CONDITION_SINGLE_INLET,
      value: stats.openInlets === 1,
      sourceId: SOURCE_SETTING,
    }),
    [CONDITION_TUNED]: Object.freeze({
      id: CONDITION_TUNED,
      value: context.config.generatorTune.enabled,
      sourceId: SOURCE_SETTING,
    }),
  });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: STEAM_TURBINE_CALCULATION_PROVIDER_ID,
    providerVersion: STEAM_TURBINE_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: STEAM_TURBINE_CALCULATION_PROVIDER_ID,
      providerVersion: STEAM_TURBINE_CALCULATION_PROVIDER_VERSION,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const bindings: Record<string, CalculationBinding> = {};
  const direct = (
    id: string,
    label: string,
    unitId: string,
    value: number,
    sourceId: string,
    kind: 'fact' | 'setting' = sourceId === SOURCE_SETTING ? 'setting' : 'fact',
  ): CalculatedQuantity => {
    session.registerMetric({ id, label, unitId, kind });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    bindings[id] = fact(id, calculated.exact, sourceId);
    builder.metric(calculated);
    return calculated;
  };
  const formula = (
    id: string,
    label: string,
    unitId: string,
    expression: Expression,
    ruleSourceId = SOURCE_RULE,
  ): CalculatedQuantity => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    const formulaId = `formula.${id}`;
    session.formulas.register({
      id: formulaId,
      metricId: id,
      expression,
      outputUnitId: unitId,
      ruleSourceId,
    });
    const trace = session.engine.evaluateFormula(formulaId, { values: bindings, conditions });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    builder.metric(calculated);
    return calculated;
  };
  const hidden = (value: number, unitId: string) => constant(
    quantity(value, session.semantics.units.get(unitId)),
    { visible: false },
  );

  const inletCount = direct(
    'steam-turbine.open-inlets',
    '开启进气口数量',
    'scalar',
    stats.openInlets,
    SOURCE_SETTING,
  );
  const flowPerInlet = direct(
    'steam-turbine.flow-per-inlet',
    '每个进气口蒸汽流量',
    'g/second/process',
    STEAM_TURBINE.steamFlowKgSPerInlet * 1000,
    SOURCE_GAME,
  );
  const steamFlow = formula(
    'steam-turbine.steam-flow',
    '每台蒸汽处理量',
    'g/second/process',
    conditional(
      CONDITION_ACTIVE,
      multiply(input(inletCount.key), input(flowPerInlet.key)),
      hidden(0, 'g/second/process'),
    ),
  );
  const waterFlow = formula(
    'steam-turbine.water-flow',
    '每台水产出量',
    'g/second/process',
    input(steamFlow.key),
  );
  const steamFlowKgS = formula(
    'steam-turbine.steam-flow-kgs',
    '蒸汽质量流量',
    'steam-turbine/kg/second/process',
    asUnit(input(steamFlow.key), 'steam-turbine/kg/second/process'),
  );

  const steamTemperature = direct(
    'steam-turbine.steam-temperature',
    '入口蒸汽温度',
    'celsius',
    stats.steamTempC,
    SOURCE_SETTING,
  );
  const waterTemperature = direct(
    'steam-turbine.water-temperature',
    '出水温度',
    'celsius',
    STEAM_TURBINE.outputWaterTempC,
    SOURCE_GAME,
  );
  const temperatureDrop = formula(
    'steam-turbine.temperature-drop',
    '蒸汽降温温差',
    'celsius',
    maximum(
      subtract(input(steamTemperature.key), input(waterTemperature.key)),
      hidden(0, 'celsius'),
    ),
  );
  const specificHeat = direct(
    'steam-turbine.specific-heat',
    '蒸汽比热容',
    'steam-turbine/kDTU/kg/celsius',
    specificHeatCapacityOf(STEAM_TURBINE.steamMaterialId),
    SOURCE_GAME,
  );
  const absorbedHeat = formula(
    'steam-turbine.absorbed-heat',
    '蒸汽降温释放热量',
    'kDTU/second/process',
    conditional(
      CONDITION_ACTIVE,
      multiply(input(steamFlowKgS.key), input(specificHeat.key), input(temperatureDrop.key)),
      hidden(0, 'kDTU/second/process'),
    ),
  );
  const wasteFraction = direct(
    'steam-turbine.returned-heat-fraction',
    '吸收热量的回热比例',
    'scalar',
    STEAM_TURBINE.wasteHeatFraction,
    SOURCE_GAME,
  );
  const selfHeat = direct(
    'steam-turbine.self-heat',
    '建筑自身发热',
    'kDTU/second/process',
    STEAM_TURBINE.selfHeatKDTUPerS,
    SOURCE_GAME,
  );
  const returnedHeat = formula(
    'steam-turbine.returned-heat',
    '涡轮向环境释放热量',
    'kDTU/second/process',
    conditional(
      CONDITION_ACTIVE,
      add(multiply(input(absorbedHeat.key), input(wasteFraction.key)), input(selfHeat.key)),
      hidden(0, 'kDTU/second/process'),
    ),
  );
  formula(
    'steam-turbine.net-deleted-heat',
    '涡轮净删除热量',
    'kDTU/second/process',
    subtract(input(absorbedHeat.key), input(returnedHeat.key)),
  );

  const idealDrop = direct(
    'steam-turbine.ideal-temperature-drop',
    '满功率基准温差',
    'celsius',
    STEAM_TURBINE.idealSteamTempC - STEAM_TURBINE.outputWaterTempC,
    SOURCE_GAME,
  );
  const temperatureScale = formula(
    'steam-turbine.temperature-power-scale',
    '温度功率倍率',
    'scalar',
    divide(input(temperatureDrop.key), input(idealDrop.key)),
  );
  const maximumFlow = direct(
    'steam-turbine.maximum-flow',
    '五口满载蒸汽流量',
    'steam-turbine/kg/second/process',
    STEAM_TURBINE.maxSteamFlowKgS,
    SOURCE_GAME,
  );
  const massScale = formula(
    'steam-turbine.mass-power-scale',
    '流量功率倍率',
    'scalar',
    divide(input(steamFlowKgS.key), input(maximumFlow.key)),
  );
  const nameplatePower = direct(
    'steam-turbine.nameplate-power',
    '铭牌发电功率',
    'watt/process',
    STEAM_TURBINE.maxPowerW,
    SOURCE_GAME,
  );
  const rawPower = formula(
    'steam-turbine.raw-power',
    '温度与流量对应功率',
    'watt/process',
    multiply(input(nameplatePower.key), input(temperatureScale.key), input(massScale.key)),
  );
  const inletPowerCap = formula(
    'steam-turbine.inlet-power-cap',
    '当前进气口功率上限',
    'watt/process',
    conditional(
      CONDITION_SINGLE_INLET,
      multiply(input(nameplatePower.key), hidden(0.5, 'scalar')),
      input(nameplatePower.key),
    ),
  );
  const basePower = formula(
    'steam-turbine.base-power',
    '未调校发电功率',
    'watt/process',
    conditional(
      CONDITION_ACTIVE,
      minimum(input(rawPower.key), input(inletPowerCap.key)),
      hidden(0, 'watt/process'),
    ),
  );

  // The generated-power metric is part of the same Bundle even though power is
  // not a material edge. This prevents node-only formulas from escaping the
  // coverage catalog.
  const tuneMachinery = direct(
    'steam-turbine.power-tune.machinery',
    '工程师机械属性',
    'scalar',
    context.config.generatorTune.tunerMachinery,
    SOURCE_SETTING,
  );
  const tuneBaseDuration = direct(
    'steam-turbine.power-tune.base-duration',
    '基础调校持续时间',
    'cycle',
    GENERATOR_TUNE_BASE_DURATION_CYCLES,
    SOURCE_GAME,
  );
  const tuneDurationPerMachinery = direct(
    'steam-turbine.power-tune.duration-per-machinery',
    '每点机械属性的持续时间增幅',
    'scalar',
    GENERATOR_TUNE_DURATION_PER_MACHINERY,
    SOURCE_GAME,
  );
  const tuneDuration = formula(
    'steam-turbine.power-tune.duration',
    '当前调校持续时间',
    'cycle',
    multiply(
      input(tuneBaseDuration.key),
      add(hidden(1, 'scalar'), multiply(input(tuneMachinery.key), input(tuneDurationPerMachinery.key))),
    ),
    SOURCE_TUNE_RULE,
  );
  const tuneWorkSpeedPerMachinery = direct(
    'steam-turbine.power-tune.speed-per-machinery',
    '每点机械属性的安装速度加成',
    'scalar',
    MACHINERY_WORK_SPEED_PER_POINT,
    SOURCE_GAME,
  );
  const tuneLightBonus = direct(
    'steam-turbine.power-tune.light-bonus',
    '明亮工作区安装速度加成',
    'scalar',
    context.config.generatorTune.installerLit ? LIT_WORK_SPEED_BONUS : 0,
    SOURCE_SETTING,
  );
  const tuneWorkSpeed = formula(
    'steam-turbine.power-tune.work-speed',
    '芯片安装速度倍率',
    'scalar',
    add(
      hidden(1, 'scalar'),
      multiply(input(tuneMachinery.key), input(tuneWorkSpeedPerMachinery.key)),
      input(tuneLightBonus.key),
    ),
    SOURCE_TUNE_RULE,
  );
  const tuneBaseInstallSeconds = direct(
    'steam-turbine.power-tune.base-install-seconds',
    '基础安装工时',
    'second',
    GENERATOR_TUNE_BASE_INSTALL_SECONDS,
    SOURCE_GAME,
  );
  const tuneInstallSeconds = formula(
    'steam-turbine.power-tune.install-seconds',
    '当前安装净工时',
    'second',
    divide(input(tuneBaseInstallSeconds.key), input(tuneWorkSpeed.key)),
    SOURCE_TUNE_RULE,
  );
  const tuneUptime = formula(
    'steam-turbine.power-tune.uptime',
    '调校长期生效比例',
    'scalar',
    conditional(
      CONDITION_TUNED,
      divide(
        asUnit(input(tuneDuration.key), 'second'),
        add(asUnit(input(tuneDuration.key), 'second'), input(tuneInstallSeconds.key)),
      ),
      hidden(0, 'scalar'),
    ),
    SOURCE_TUNE_RULE,
  );
  const activeTuneBonus = direct(
    'steam-turbine.power-tune.active-bonus',
    '调校生效时发电增幅',
    'scalar',
    GENERATOR_TUNE_POWER_MULTIPLIER - 1,
    SOURCE_GAME,
  );
  const tunePowerMultiplier = formula(
    'steam-turbine.power-tune.multiplier',
    '调校长期平均发电倍率',
    'scalar',
    add(hidden(1, 'scalar'), multiply(input(activeTuneBonus.key), input(tuneUptime.key))),
    SOURCE_TUNE_RULE,
  );
  const generatedPower = formula(
    'steam-turbine.generated-power',
    '长期平均发电功率',
    'watt/process',
    multiply(input(basePower.key), input(tunePowerMultiplier.key)),
    SOURCE_TUNE_RULE,
  );

  const expect = (label: string, value: CalculatedQuantity, expected: number, unitId: string) => {
    const target = quantity(expected, session.semantics.units.get(unitId));
    if (value.exact.kind !== 'quantity' || !quantitiesNear(value.exact, target)) {
      throw new Error(`Steam Turbine Provider formula no longer matches ${label}`);
    }
  };
  expect('steam flow model', steamFlow, stats.steamFlowGs, 'g/second/process');
  expect('water flow model', waterFlow, stats.waterOutGs, 'g/second/process');
  expect('absorbed heat model', absorbedHeat, stats.heatAbsorbedKDTUPerS, 'kDTU/second/process');
  expect('returned heat model', returnedHeat, stats.turbineHeatKDTUPerS, 'kDTU/second/process');
  expect('base power model', basePower, stats.powerW, 'watt/process');
  expect(
    'tuned power model',
    generatedPower,
    tunedGeneratorPowerW(stats.powerW, context.config.generatorTune),
    'watt/process',
  );

  const materialPorts: ExplainedPort[] = [];
  if (stats.active) {
    const steamPlayer = projectPlayerFlowValue({
      session,
      key: 'steam-turbine.steam-flow.player',
      label: '每周期蒸汽输入量',
      materialId: 'Steam',
      unitLabel: context.identity.unitLabel,
      solverCoefficient: steamFlow,
    });
    const waterPlayer = projectPlayerFlowValue({
      session,
      key: 'steam-turbine.water-flow.player',
      label: '每周期水产出量',
      materialId: 'Water',
      unitLabel: context.identity.unitLabel,
      solverCoefficient: waterFlow,
    });
    const heatPlayer = projectPlayerFlowValue({
      session,
      key: 'steam-turbine.returned-heat.player',
      label: '每周期环境热量',
      materialId: 'Heat',
      unitLabel: context.identity.unitLabel,
      solverCoefficient: returnedHeat,
    });
    builder.metric(steamPlayer).metric(waterPlayer).metric(heatPlayer);
    materialPorts.push(
      createExplainedPort({
        portKey: 'steam-turbine/input/Steam/material',
        direction: 'input',
        materialId: 'Steam',
        playerValue: steamPlayer,
        solverCoefficient: steamFlow,
        temperature: steamTemperature,
        display: { mode: 'coefficient', unitId: playerFlowUnitId('Steam', context.identity.unitLabel), digits: 2 },
        session,
      }),
      createExplainedPort({
        portKey: 'steam-turbine/output/Water/material',
        direction: 'output',
        materialId: 'Water',
        playerValue: waterPlayer,
        solverCoefficient: waterFlow,
        temperature: waterTemperature,
        display: { mode: 'coefficient', unitId: playerFlowUnitId('Water', context.identity.unitLabel), digits: 2 },
        session,
      }),
      createExplainedPort({
        portKey: 'steam-turbine/output/Heat/returned',
        direction: 'output',
        materialId: 'Heat',
        role: 'heat',
        playerValue: heatPlayer,
        solverCoefficient: returnedHeat,
        display: { mode: 'coefficient', unitId: playerFlowUnitId('Heat', context.identity.unitLabel), digits: 2 },
        session,
      }),
    );
  }
  const tunePort = buildGeneratorTuneMaintenancePort({
    session,
    builder,
    config: context.config.generatorTune,
    unitLabel: context.identity.unitLabel,
    keyPrefix: 'steam-turbine.maintenance',
    portKey: 'steam-turbine/input/PowerStationTools/generator-tune',
  });
  const allPorts = tunePort ? [...materialPorts, tunePort] : materialPorts;
  allPorts.forEach((port) => builder.visiblePort(port));
  builder.recipe(context.identity.processId, '蒸汽涡轮热力账', allPorts);
  return builder.build(Object.values(conditions));
}

function scenarioConfig(
  steamTempC: number,
  openInlets: number,
  generatorTune: Partial<GeneratorTuneConfig> = {},
): SteamTurbineProviderConfig {
  return Object.freeze({
    steamTurbine: Object.freeze(normalizeSteamTurbineNodeConfig({ steamTempC, openInlets })),
    generatorTune: Object.freeze(normalizeGeneratorTuneConfig(generatorTune)),
  });
}

function generatorTuneCapability(
  base: SteamTurbineProviderConfig,
): ProviderCapability<SteamTurbineProviderConfig> {
  const config: SteamTurbineProviderConfig = Object.freeze({
    steamTurbine: base.steamTurbine,
    generatorTune: Object.freeze(normalizeGeneratorTuneConfig({
      ...base.generatorTune,
      enabled: true,
    })),
  });
  return Object.freeze({
    capabilityId: 'generator-tune',
    label: '使用芯片',
    visibility: 'advanced',
    existingTarget: true,
    config,
    expose: Object.freeze([{ direction: 'input' as const, materialId: POWER_STATION_TOOLS_MATERIAL_ID }]),
  });
}

export const steamTurbineCalculationProvider: CalculationProvider<SteamTurbineProviderConfig> = Object.freeze({
  id: STEAM_TURBINE_CALCULATION_PROVIDER_ID,
  version: STEAM_TURBINE_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '蒸汽涡轮',
    owner: 'calculation-provider/steam-turbine',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeConfig,
  evaluate: evaluateSteamTurbine,
  capabilities(_identity: ProcessIdentity, baseConfig?: unknown) {
    return Object.freeze([generatorTuneCapability(normalizeConfig(isRecord(baseConfig) ? baseConfig : {}))]);
  },
  resolveCapabilityTarget(identity: ProcessIdentity, capabilityId: string, baseConfig?: unknown) {
    if (identity.entityId !== STEAM_TURBINE.id || capabilityId !== 'generator-tune') {
      return Object.freeze({ kind: 'incompatible' as const, reason: '这个蒸汽涡轮能力不兼容当前目标' });
    }
    const current = normalizeConfig(isRecord(baseConfig) ? baseConfig : {});
    return Object.freeze({
      kind: current.generatorTune.enabled ? 'already-active' as const : 'available' as const,
      capability: generatorTuneCapability(current),
    });
  },
  scenarios(_identity: ProcessIdentity, baseConfig?: unknown) {
    const base = normalizeConfig(isRecord(baseConfig) ? baseConfig : {});
    const scenarios: ProviderScenario<SteamTurbineProviderConfig>[] = [
      Object.freeze({ scenarioId: 'current', label: '当前设置', config: base }),
      Object.freeze({ scenarioId: 'below-threshold', label: '低于启动温度', config: scenarioConfig(124.99, 5) }),
      Object.freeze({ scenarioId: 'threshold', label: '启动温度边界', config: scenarioConfig(125, 5) }),
      Object.freeze({ scenarioId: 'ideal-five-inlets', label: '200°C 五口满载', config: scenarioConfig(200, 5) }),
      Object.freeze({ scenarioId: 'hot-one-inlet', label: '620°C 单口封顶', config: scenarioConfig(620, 1) }),
      Object.freeze({
        scenarioId: 'tuned',
        label: '工程师调校长期平均',
        config: scenarioConfig(200, 5, { enabled: true, tunerMachinery: 10, installerLit: true }),
      }),
    ];
    return Object.freeze(scenarios);
  },
});
