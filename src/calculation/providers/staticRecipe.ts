import { nameOf, recipes } from '../../data/database';
import { OXYLITE_FORGE_SCENARIO_ID, OXYLITE_REFINERY_RECIPE_ID, oxyliteRefineryPortFactor } from '../../data/oxyliteRefineryModel';
import {
  REEF_GENERATOR_ACTIVE_FRACTION,
  REEF_GENERATOR_AVERAGE_POWER_W,
  REEF_GENERATOR_PEAK_POWER_W,
  isTunableGeneratorEntityId,
  normalizeGeneratorTuneConfig,
  POWER_STATION_TOOLS_MATERIAL_ID,
} from '../../data/generatorTuneModel';
import {
  add,
  constant,
  fact,
  input,
  multiply,
  quantitiesNear,
  quantity,
  subtract,
} from '../../explain/core';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderCapability,
  type ProviderScenario,
} from '../runtime';
import type { CatalogProviderConfig } from './processConfig';
import { playerFlowUnitId, projectPlayerFlowValue, solverFlowUnitId } from './playerFlow';
import { buildGeneratorTuneMaintenancePort } from './generatorTune';
import {
  STATIC_RECIPE_DERIVED_PORT_KEY_SET,
  STATIC_RECIPE_PROCESS_ID_SET,
} from './staticRecipeCatalog';

export const STATIC_RECIPE_PROVIDER_ID = 'static-recipe';
export const STATIC_RECIPE_PROVIDER_VERSION = 3;

const SOURCE_GAME = 'static-recipe.source.game-data';
const SOURCE_BUILDING_HEAT = 'static-recipe.source.building-heat-ledger';

function isCatalogConfig(value: unknown): value is CatalogProviderConfig {
  if (!value || typeof value !== 'object') return false;
  const process = (value as { process?: unknown }).process;
  return !!process && typeof process === 'object'
    && Array.isArray((process as { inputs?: unknown }).inputs)
    && Array.isArray((process as { outputs?: unknown }).outputs);
}

function generatorTuneCapability(
  identity: ProcessIdentity,
  baseConfig: CatalogProviderConfig,
): ProviderCapability<CatalogProviderConfig> | undefined {
  if (!isTunableGeneratorEntityId(identity.entityId)) return undefined;
  const generatorTune = Object.freeze(normalizeGeneratorTuneConfig({
    ...(baseConfig.nodeData.generatorTune ?? {}),
    enabled: true,
  }));
  const config: CatalogProviderConfig = Object.freeze({
    ...baseConfig,
    nodeData: Object.freeze({ ...baseConfig.nodeData, generatorTune }),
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

function evaluateStaticRecipe(context: ProcessCalculationContext<CatalogProviderConfig>): ProcessCalculationBundle {
  const config = context.config;
  if (!STATIC_RECIPE_PROCESS_ID_SET.has(config.process.identity.processId)) {
    throw new Error(`Static recipe Provider rejected unreviewed process ${config.process.identity.processId}`);
  }
  const session = new CalculationSession(STATIC_RECIPE_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_BUILDING_HEAT, label: '建筑热量账规则', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: STATIC_RECIPE_PROVIDER_ID,
    providerVersion: STATIC_RECIPE_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: STATIC_RECIPE_PROVIDER_ID,
      providerVersion: STATIC_RECIPE_PROVIDER_VERSION,
      process: config.process,
      generatorTune: config.nodeData.generatorTune,
      ...(context.identity.processId === OXYLITE_REFINERY_RECIPE_ID
        ? { oxyliteForgeEnabled: config.nodeData.manualWork?.fabricatorSupport === true } : {}),
      activeRecipeIds: context.activeRecipeIds,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: config,
    session,
  });
  const recipeKey = config.process.identity.processId;

  // This process deliberately has no material ports: liquid is retained by the
  // mounted geyser system. Its long-term electrical result is still a real
  // calculated subject and therefore must be represented by replayable
  // evidence instead of disappearing from coverage merely because no edge can
  // point at it.
  if (recipeKey === 'b:ReefGenerator#power') {
    const peakKey = 'static-recipe.reef-generator.peak-power';
    const dutyKey = 'static-recipe.reef-generator.active-fraction';
    const averageKey = 'static-recipe.reef-generator.average-power';
    const watt = session.semantics.units.get('watt/process');
    const scalar = session.semantics.units.get('scalar');
    session.registerMetric({ id: peakKey, label: '喷发时峰值发电功率', unitId: watt.id, kind: 'fact' });
    session.registerMetric({ id: dutyKey, label: '喷发周期占比', unitId: scalar.id, kind: 'fact' });
    session.registerMetric({ id: averageKey, label: '长期平均发电功率', unitId: watt.id, kind: 'result' });
    const peak = session.direct(peakKey, quantity(REEF_GENERATOR_PEAK_POWER_W, watt), SOURCE_GAME);
    const duty = session.direct(dutyKey, quantity(REEF_GENERATOR_ACTIVE_FRACTION, scalar), SOURCE_GAME);
    builder.metric(peak).metric(duty);
    session.formulas.register({
      id: 'formula.static-recipe.reef-generator.average-power',
      metricId: averageKey,
      expression: multiply(input(peakKey), input(dutyKey)),
      outputUnitId: watt.id,
      ruleSourceId: SOURCE_GAME,
    });
    const average = session.fromTrace(session.engine.evaluateFormula(
      'formula.static-recipe.reef-generator.average-power',
      { values: {
        [peakKey]: fact(peakKey, peak.exact, SOURCE_GAME),
        [dutyKey]: fact(dutyKey, duty.exact, SOURCE_GAME),
      } },
    ));
    if (average.exact.kind !== 'quantity'
      || !quantitiesNear(average.exact, quantity(REEF_GENERATOR_AVERAGE_POWER_W, watt))) {
      throw new Error('Reef Generator Provider formula no longer matches the power model');
    }
    builder.metric(average);
  }

  const derivedCoefficient = (
    key: string,
    direction: 'input' | 'output',
    materialId: string,
    index: number,
    expectedRate: number,
  ) => {
    const reviewedPortKey = `${recipeKey}/${direction}/${materialId}/${index}`;
    if (!STATIC_RECIPE_DERIVED_PORT_KEY_SET.has(reviewedPortKey)) return undefined;
    if (reviewedPortKey !== 'b:MassiveHeatSink#0/input/Heat/1') {
      throw new Error(`Static recipe derived port ${reviewedPortKey} has no formula implementation`);
    }
    const raw = recipes.find((recipe) => recipe.id === context.identity.entityId);
    const selfHeat = Number(raw?.selfHeat_kW);
    const exhaustHeat = Number(raw?.exhaustHeat_kW);
    if (!Number.isFinite(selfHeat) || !Number.isFinite(exhaustHeat)) {
      throw new Error('MassiveHeatSink heat formula requires selfHeat_kW and exhaustHeat_kW game fields');
    }
    const unit = session.semantics.units.get('kDTU/second/process');
    const selfKey = `${key}.self-heat`;
    const exhaustKey = `${key}.exhaust-heat`;
    session.registerMetric({ id: selfKey, label: '建筑自身热量变化', unitId: unit.id, kind: 'fact' });
    session.registerMetric({ id: exhaustKey, label: '建筑环境热量变化', unitId: unit.id, kind: 'fact' });
    const self = session.direct(selfKey, quantity(selfHeat, unit), SOURCE_GAME);
    const exhaust = session.direct(exhaustKey, quantity(exhaustHeat, unit), SOURCE_GAME);
    builder.metric(self).metric(exhaust);
    const formulaId = `formula.${key}`;
    session.formulas.register({
      id: formulaId,
      metricId: key,
      expression: subtract(
        constant(quantity(0, unit), { visible: false }),
        add(input(selfKey), input(exhaustKey)),
      ),
      outputUnitId: unit.id,
      ruleSourceId: SOURCE_BUILDING_HEAT,
    });
    const calculated = session.fromTrace(session.engine.evaluateFormula(formulaId, {
      values: {
        [selfKey]: fact(selfKey, quantity(selfHeat, unit), SOURCE_GAME),
        [exhaustKey]: fact(exhaustKey, quantity(exhaustHeat, unit), SOURCE_GAME),
      },
    }));
    if (calculated.exact.kind !== 'quantity'
      || !quantitiesNear(calculated.exact, quantity(expectedRate, unit))) {
      throw new Error(`Static recipe heat formula drifted from ${reviewedPortKey}`);
    }
    return calculated;
  };

  // This option changes the continuous converter's material rates only. Base
  // rates and the Forge rate factor are separate replayable game facts.
  const forgeFactorKey = 'static-recipe.oxylite-forge-rate-factor';
  let forgeFactorRegistered = false;
  const buildForgeCoefficient = (key: string, rate: number, unitId: string, factor: number, label: string) => {
    const unit = session.semantics.units.get(unitId);
    const scalar = session.semantics.units.get('scalar');
    const baseKey = `${key}.base`;
    if (!forgeFactorRegistered) {
      session.registerMetric({ id: forgeFactorKey, label: '锻造工具转换速率倍率', unitId: scalar.id, kind: 'fact' });
      builder.metric(session.direct(forgeFactorKey, quantity(factor, scalar), SOURCE_GAME));
      forgeFactorRegistered = true;
    }
    session.registerMetric({ id: baseKey, label, unitId, kind: 'fact' });
    builder.metric(session.direct(baseKey, quantity(rate, unit), SOURCE_GAME));
    const formulaId = `formula.${key}`;
    session.formulas.register({
      id: formulaId, metricId: key, expression: multiply(input(baseKey), input(forgeFactorKey)),
      outputUnitId: unitId, ruleSourceId: SOURCE_GAME,
    });
    return session.fromTrace(session.engine.evaluateFormula(formulaId, { values: {
      [baseKey]: fact(baseKey, quantity(rate, unit), SOURCE_GAME),
      [forgeFactorKey]: fact(forgeFactorKey, quantity(factor, scalar), SOURCE_GAME),
    } }));
  };

  const buildPorts = (ports: CatalogProviderConfig['process']['inputs'], direction: 'input' | 'output') => ports.map((port, index) => {
    const key = `static-recipe.${recipeKey}.${direction}.${port.materialId}.${index}`;
    const materialName = nameOf(port.materialId);
    const label = `${materialName}${direction === 'input' ? '基础输入速率' : '基础输出速率'}`;
    const portUnitId = solverFlowUnitId(port.materialId);
    const reviewedPortKey = `${recipeKey}/${direction}/${port.materialId}/${index}`;
    const forgeFactor = oxyliteRefineryPortFactor(recipeKey, direction, port.materialId, config.nodeData.manualWork);
    session.registerMetric({
      id: key,
      label: forgeFactor === 1 ? label : `${materialName}${direction === 'input' ? '实际输入速率' : '实际输出速率'}`,
      unitId: portUnitId,
      kind: forgeFactor !== 1 || STATIC_RECIPE_DERIVED_PORT_KEY_SET.has(reviewedPortKey) ? 'result' : 'fact',
    });
    const coefficient = (forgeFactor !== 1
      ? buildForgeCoefficient(key, port.rate, portUnitId, forgeFactor, label)
      : derivedCoefficient(key, direction, port.materialId, index, port.rate))
      ?? session.direct(
        key,
        quantity(port.rate, session.semantics.units.get(portUnitId)),
        SOURCE_GAME,
      );
    builder.metric(coefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${key}.player`,
      label: `${materialName}${direction === 'input' ? '每周期输入量' : '每周期输出量'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient: coefficient,
    });
    builder.metric(playerValue);
    let temperature;
    if (direction === 'output' && port.temperatureC != null && Number.isFinite(port.temperatureC)) {
      const temperatureKey = `${key}.temperature`;
      session.registerMetric({ id: temperatureKey, label: `${nameOf(port.materialId)}固定产出温度`, unitId: 'celsius', kind: 'fact' });
      temperature = session.direct(
        temperatureKey,
        quantity(port.temperatureC, session.semantics.units.get('celsius')),
        SOURCE_GAME,
      );
      builder.metric(temperature);
    }
    return createExplainedPort({
      portKey: `${recipeKey}/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      ...(port.itemMaterial ? { itemMaterial: port.itemMaterial } : {}),
      role: port.materialId === 'Heat' ? 'heat' : 'material',
      playerValue,
      solverCoefficient: coefficient,
      ...(temperature ? { temperature } : {}),
      display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel), digits: 2 },
      session,
    });
  });
  const ports = [
    ...buildPorts(config.process.inputs, 'input'),
    ...buildPorts(config.process.outputs, 'output'),
  ];
  const ownsNodeLevelPorts = context.identity.processId
    === (context.activeRecipeIds[0] ?? context.identity.processId);
  const tunePort = ownsNodeLevelPorts && isTunableGeneratorEntityId(context.identity.entityId)
    ? buildGeneratorTuneMaintenancePort({
        session,
        builder,
        config: config.nodeData.generatorTune,
        unitLabel: context.identity.unitLabel,
        keyPrefix: `static-recipe.${recipeKey}.generator-tune`,
        portKey: `${recipeKey}/input/PowerStationTools/generator-tune`,
      })
    : undefined;
  if (tunePort) ports.push(tunePort);
  builder.recipe(recipeKey, config.process.identity.entityName, ports);
  ports.forEach((port) => builder.visiblePort(port));
  return builder.build();
}

export const staticRecipeCalculationProvider: CalculationProvider<CatalogProviderConfig> = Object.freeze({
  id: STATIC_RECIPE_PROVIDER_ID,
  version: STATIC_RECIPE_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '固定配方',
    owner: 'calculation-provider/static-recipe',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize(rawConfig: unknown) {
    if (!isCatalogConfig(rawConfig)) throw new Error('Static recipe Provider requires a catalog process snapshot');
    if (!STATIC_RECIPE_PROCESS_ID_SET.has(rawConfig.process.identity.processId)) {
      throw new Error(`Static recipe Provider rejected unreviewed process ${rawConfig.process.identity.processId}`);
    }
    return rawConfig;
  },
  evaluate: evaluateStaticRecipe,
  capabilities(identity: ProcessIdentity, baseConfig?: unknown) {
    if (!isCatalogConfig(baseConfig)) return Object.freeze([]);
    const capability = generatorTuneCapability(identity, baseConfig);
    return capability ? Object.freeze([capability]) : Object.freeze([]);
  },
  resolveCapabilityTarget(identity: ProcessIdentity, capabilityId: string, baseConfig?: unknown) {
    if (capabilityId !== 'generator-tune' || !isTunableGeneratorEntityId(identity.entityId)) {
      return Object.freeze({ kind: 'incompatible' as const, reason: '这个固定配方驱动不支持电控站调校' });
    }
    if (!isCatalogConfig(baseConfig)) {
      return Object.freeze({ kind: 'incompatible' as const, reason: '目标发电机配置无效' });
    }
    const capability = generatorTuneCapability(identity, baseConfig);
    if (!capability) return Object.freeze({ kind: 'incompatible' as const, reason: '目标发电机不能使用芯片' });
    return Object.freeze({
      kind: baseConfig.nodeData.generatorTune?.enabled ? 'already-active' as const : 'available' as const,
      capability,
    });
  },
  scenarios(identity: ProcessIdentity, baseConfig?: unknown) {
    if (!isCatalogConfig(baseConfig)) return Object.freeze([]);
    const scenarios: ProviderScenario<CatalogProviderConfig>[] = [
      Object.freeze({ scenarioId: 'catalog-default', label: '游戏数据默认配方', config: baseConfig }),
    ];
    if (isTunableGeneratorEntityId(identity.entityId)) {
      const tunedConfig: CatalogProviderConfig = generatorTuneCapability(identity, Object.freeze({
        ...baseConfig,
        nodeData: Object.freeze({
          ...baseConfig.nodeData,
          generatorTune: Object.freeze({ enabled: false, tunerMachinery: 10, installerLit: true }),
        }),
      }))!.config;
      scenarios.push(Object.freeze({
        scenarioId: 'generator-tune-enabled',
        label: '发电机调校维护开启',
        config: tunedConfig,
      }));
    }
    if (identity.processId === OXYLITE_REFINERY_RECIPE_ID) {
      scenarios.push(Object.freeze({
        scenarioId: OXYLITE_FORGE_SCENARIO_ID,
        label: '氧石精炼炉启用锻造工具',
        config: Object.freeze({
          ...baseConfig,
          nodeData: Object.freeze({ ...baseConfig.nodeData, manualWork: Object.freeze({ fabricatorSupport: true }) }),
        }),
      }));
    }
    return Object.freeze(scenarios);
  },
});
