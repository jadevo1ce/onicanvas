import { nameOf } from '../../data/database';
import { ROCKET_ENGINES } from '../../data/rocketCatalog';
import { ROCKET_ENGINE_MODELS, rocketProviderIdForEngine, type RocketEngineModel } from '../../data/rocketEngineModels';
import {
  createRocketModuleInstance, defaultRocketConfig, normalizeRocketConfig, rocketPorts,
  type RocketCalculationRecord, type RocketConfig,
} from '../../data/rocketModel';
import { isRocketTravelMaterialId, rocketEngineIdFromProcessId, rocketProcessId } from '../../data/rocketIdentity';
import {
  add, asUnit, ceil, condition, conditional, derived, divide, fact, floor, input,
  maximum, minimum, multiply, nearest, quantitiesNear, quantity, round, unknownValue,
  type CalculationBinding, type Expression,
} from '../../explain/core';
import {
  CalculationSession, ProcessCalculationBundleBuilder, calculationFingerprint, createExplainedPort,
  type CalculatedQuantity, type CalculationProvider, type ProcessCalculationContext,
  type ProcessIdentity, type ProviderScenario,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue, solverFlowUnitId } from './playerFlow';

export const ROCKET_CALCULATION_PROVIDER_VERSION = 3;
export type RocketProviderConfig = Readonly<{ rocket: RocketConfig }>;
const SOURCES = {
  game: 'rocket.source.decompiled-game-data', setting: 'rocket.source.current-setting', rule: 'rocket.source.fixed-cruise-model',
} as const;
const asRecord = (value: unknown): Record<string, unknown> => value != null && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

export function normalizeRocketProviderConfig(raw: unknown, defaultEngineId = 'CO2Engine'): RocketProviderConfig {
  const outer = asRecord(raw); const node = asRecord(outer.nodeData);
  const process = asRecord(outer.process); const identity = asRecord(process.identity);
  const selected = outer.rocket ?? node.rocket;
  const fallback = rocketEngineIdFromProcessId(node.processId) ?? rocketEngineIdFromProcessId(identity.processId)
    ?? (typeof identity.entityId === 'string' ? identity.entityId : undefined) ?? defaultEngineId;
  return Object.freeze({ rocket: normalizeRocketConfig(selected, fallback) });
}

function registerRocketUnits(session: CalculationSession): void {
  const units = session.semantics.units;
  const definitions = [
    { id: 'rocket-count', symbol: '个', dimension: { event: 1 }, scale: 1 },
    { id: 'rocket-count/cycle', symbol: '个/周期', dimension: { event: 1, time: -1 }, scale: 1 },
    { id: 'rocket-count/hex', symbol: '个/星图格', dimension: { event: 1, distance: -1 }, scale: 1 },
    { id: 'rocket-kg/hex', symbol: 'kg/星图格', dimension: { mass: 1, distance: -1 }, scale: 1 },
    { id: 'rocket-height-cell', symbol: '建筑格', dimension: { building: 1 }, scale: 1 },
    { id: 'rocket-internal-distance', symbol: '内部推进单位', dimension: { distance: 1 }, scale: 1 / 600, exactScale: { numerator: '1', denominator: '600' } },
    { id: 'rocket-internal/hex', symbol: '内部推进单位/星图格', dimension: {}, scale: 1 / 600, exactScale: { numerator: '1', denominator: '600' } },
    { id: 'rocket-kg/internal-distance', symbol: 'kg/内部推进单位', dimension: { mass: 1, distance: -1 }, scale: 600 },
    { id: 'rocket-count/internal-distance', symbol: '个/内部推进单位', dimension: { event: 1, distance: -1 }, scale: 600 },
    { id: 'rocket-kg/count', symbol: 'kg账本量/个', dimension: { mass: 1, event: -1 }, scale: 1 },
  ];
  for (const definition of definitions) if (!units.has(definition.id)) units.register(definition);
}

function expressionOf(row: RocketCalculationRecord): Expression {
  const operands = (row.operands ?? []).map((key) => input(key));
  switch (row.operation) {
    case 'add': return add(...operands);
    case 'multiply': return multiply(...operands);
    case 'divide': return divide(operands[0]!, operands[1]!);
    case 'min': return minimum(...operands);
    case 'max': return maximum(...operands);
    case 'ceil': return round(operands[0]!, ceil(0, '游戏向上取整总库存'));
    case 'floor': return round(operands[0]!, floor(0, '只计完整星图格'));
    case 'convert': return asUnit(operands[0]!, row.unitId);
    case 'conditional': return conditional(row.conditionId!, operands[0]!, operands[1]!);
    default: throw new Error(`Rocket arithmetic record lacks an executable operation: ${row.key}`);
  }
}

function evaluateRocket(context: ProcessCalculationContext<RocketProviderConfig>, engineModel: RocketEngineModel) {
  if (context.identity.processId !== rocketProcessId(engineModel.engine.id)
    || context.config.rocket.engineId !== engineModel.engine.id) {
    throw new Error(`Rocket engine model ${engineModel.providerId} cannot evaluate another engine`);
  }
  const model = rocketPorts(context.config.rocket);
  if (context.identity.processId !== rocketProcessId(model.meta.config.engineId)) {
    throw new Error('Rocket Provider process identity differs from the selected engine');
  }
  const session = new CalculationSession(engineModel.providerId);
  registerRocketUnits(session);
  session.registerSource({ id: SOURCES.game, label: '游戏744825反编译火箭规则', kind: 'game-data' });
  session.registerSource({ id: SOURCES.setting, label: '当前火箭构型、装载及驾驶设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCES.rule, label: '连续巡航与固定起降工况的等效模型', kind: 'model-rule' });
  const bindings: Record<string, CalculationBinding> = {};
  const calculated = new Map<string, CalculatedQuantity>();
  const conditions = model.meta.conditions.map((row) => {
    session.registerCondition({ id: row.id, label: row.label });
    return condition(row.id, row.value, SOURCES[row.source]);
  });
  const conditionBindings = Object.fromEntries(conditions.map((binding) => [binding.id, binding]));
  const rememberFormula = (key: string, label: string, unitId: string, expression: Expression) => {
    session.registerMetric({ id: key, label, unitId, kind: 'result' });
    session.formulas.register({ id: `formula.${key}`, metricId: key, expression, outputUnitId: unitId,
      displayRounding: nearest(4, '显示保留四位小数'), ruleSourceId: SOURCES.rule });
    const trace = session.engine.evaluateFormula(`formula.${key}`, { values: bindings, conditions: conditionBindings });
    const result = session.fromTrace(trace); bindings[key] = derived(trace); calculated.set(key, result); return result;
  };
  const rememberFact = (key: string, label: string, unitId: string, value: number | null, source: string) => {
    session.registerMetric({ id: key, label, unitId, kind: source === SOURCES.setting ? 'setting' : 'fact' });
    const exact = value === null ? unknownValue(unitId, '当前构型或固定工况不足以确定此值') : quantity(value, session.semantics.units.get(unitId));
    const result = session.direct(key, exact, source);
    bindings[key] = fact(key, exact, source); calculated.set(key, result); return result;
  };
  for (const row of model.meta.records) {
    const result = row.operation
      ? rememberFormula(row.key, row.label, row.unitId, expressionOf(row))
      : rememberFact(row.key, row.label, row.unitId, row.value, SOURCES[row.source]);
    // Native arithmetic is replayed from the domain's operation record, never a decorative formula.
    if (row.value !== null && (result.exact.kind !== 'quantity' || !quantitiesNear(result.exact, quantity(row.value, session.semantics.units.get(row.unitId))))) {
      throw new Error(`Rocket native evidence diverged from the domain calculation: ${row.key}`);
    }
  }
  const builder = new ProcessCalculationBundleBuilder({
    providerId: engineModel.providerId, providerVersion: ROCKET_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({ identity: context.identity, config: context.config, gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds, graphContext: context.graphContext }),
    normalizedConfig: context.config, session,
  });
  rememberFact('rocket.process-count', '单艘构型的额定基准', 'process-instance', 1, SOURCES.rule);
  // Existing item/particle ledgers encode one unit as one kilogram; this is bookkeeping, not physical mass.
  rememberFact('rocket.count-ledger-mass', '计件资源的内部账本换算', 'rocket-kg/count', 1, SOURCES.rule);
  const rows = [
    ...model.inputs.map((port) => ({ port, direction: 'input' as const })),
    ...model.outputs.map((port) => ({ port, direction: 'output' as const })),
  ];
  const explained = rows.map(({ port, direction }) => {
    const prefix = `${port.metricKey}.port`;
    const travel = isRocketTravelMaterialId(port.materialId);
    const heat = port.materialId === 'Heat';
    const countBased = port.materialId === 'HighEnergyParticle' || port.materialId === 'OrbitalResearchDatabank';
    const perCycleKey = countBased
      ? rememberFormula(`${prefix}.ledger`, '计件资源的每周期账本用量', 'kg/cycle', multiply(input(port.metricKey), input('rocket.count-ledger-mass'))).key
      : port.metricKey;
    const perInstanceUnit = travel ? 'hex/cycle/process' : heat ? 'kDTU/second/process' : 'kg/cycle/process';
    const perInstance = heat
      ? calculated.get(perCycleKey)!
      : rememberFormula(`${prefix}.per-instance`, travel ? '单艘额定巡航能力'
        : direction === 'output' ? '单艘平均回收产物' : '单艘额定巡航资源需求',
      perInstanceUnit, divide(input(perCycleKey), input('rocket.process-count')));
    const solverCoefficient = heat ? rememberFormula(`${prefix}.solver`, '尾焰回收热量的内部速率',
      'kDTU/second/process', multiply(input(perCycleKey), input('rocket.one')))
      : rememberFormula(`${prefix}.solver`, travel ? '巡航距离的内部速率'
        : direction === 'output' ? '回收产物的内部速率' : '推进资源的内部速率',
      solverFlowUnitId(port.materialId), asUnit(input(perInstance.key), solverFlowUnitId(port.materialId)));
    if (solverCoefficient.exact.kind === 'quantity' && !quantitiesNear(solverCoefficient.exact, quantity(port.rate, session.semantics.units.get(solverFlowUnitId(port.materialId))))) {
      throw new Error(`Rocket port unit conversion differs from its canonical coefficient: ${port.portKey}`);
    }
    const playerValue = projectPlayerFlowValue({ session, key: `${prefix}.player`,
      label: travel ? '单艘每周期星图距离'
        : direction === 'output' ? `${nameOf(port.materialId)}每艘回收产出` : `${nameOf(port.materialId)}每艘需求`,
      materialId: port.materialId, unitLabel: context.identity.unitLabel, solverCoefficient });
    calculated.set(playerValue.key, playerValue);
    const result = createExplainedPort({ portKey: port.portKey, direction, materialId: port.materialId, role: heat ? 'heat' : 'material',
      playerValue, solverCoefficient, display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel), digits: 3 }, session });
    builder.visiblePort(result); return result;
  });
  calculated.forEach((metric) => builder.metric(metric));
  model.meta.diagnostics.forEach((diagnostic) => builder.diagnostic({ level: diagnostic.severity, code: `rocket.${diagnostic.code}`, message: rocketDiagnosticLabel(diagnostic.code) }));
  builder.recipe(rocketProcessId(model.meta.config.engineId), context.identity.entityName, explained);
  return builder.build(conditions);
}

const DIAGNOSTIC_LABELS: Record<string, string> = {
  'unknown-engine': '未知火箭引擎', 'unknown-module': '未知火箭模块', 'duplicate-instance': '模块实例身份重复',
  'duplicate-command': '只能安装一个载人驾驶舱', 'duplicate-robot': '只能安装一个机器人驾驶模块',
  'missing-nosecone': '缺少前锥', 'missing-command': '缺少驾驶模块', 'top-only': '前锥必须位于顶端',
  'height-exceeded': '火箭超过引擎高度上限', 'incompatible-fuel': '所装燃料不适配当前引擎',
  'missing-fuel-tank': '缺少必要的液体燃料舱', 'missing-oxidizer-tank': '缺少必要的氧化剂舱',
  'incompatible-fuel-tank': '液体燃料舱不适配当前引擎', 'incompatible-oxidizer': '氧化剂与储罐不匹配',
  'invalid-load': '装载量无效', 'load-exceeded': '装载超过容量', 'invalid-pilot-skill': '驾驶属性无效',
  'invalid-exhaust-distance': '尾气回收升降距离无效', 'invalid-exhaust-interval': '尾气回收任务间隔无效',
  'invalid-exhaust-recovery-rate': '尾气回收率无效',
  'empty-fuel': '没有可用推进燃料；显示额定工况', 'empty-oxidizer': '没有可用氧化剂；显示额定工况',
  'robot-databanks-empty': '机器人数据库不足', 'robot-speed-changes': '数据库耗尽将改变驾驶速度',
  'rounded-range': '游戏取整允许的航程超过名义库存预算', 'temporary-control': '任务控制加成只表示当前生效工况',
  'unmodeled-mission': '首版未计算功能舱任务产出',
};
export const rocketDiagnosticLabel = (code: string): string => DIAGNOSTIC_LABELS[code] ?? '火箭配置需要检查';

function scenarios(identity: ProcessIdentity, base?: unknown): readonly ProviderScenario<RocketProviderConfig>[] {
  const engineId = rocketEngineIdFromProcessId(identity.processId) ?? identity.entityId;
  const current = normalizeRocketProviderConfig(base ?? { rocket: defaultRocketConfig(engineId) });
  const engine = ROCKET_ENGINES.find((entry) => entry.id === engineId);
  const complete = defaultRocketConfig(engineId);
  if (engine?.requiresOxidizer) complete.modules.push(createRocketModuleInstance('SmallOxidizerTank', 'oxidizer'));
  if (engine && engine.fuelCapacity === 0) complete.modules.push(createRocketModuleInstance('LiquidFuelTankCluster', 'fuel'));
  complete.modules.push(createRocketModuleInstance('HabitatModuleSmall', 'crew'));
  const robot = { ...complete, modules: [
    ...complete.modules.filter((module) => module.moduleId !== 'HabitatModuleSmall'),
    createRocketModuleInstance('RoboPilotModule', 'robot'), createRocketModuleInstance('NoseconeBasic', 'nose'),
  ] };
  const variants: ProviderScenario<RocketProviderConfig>[] = [
    { scenarioId: 'current', label: '当前构型', config: current },
    { scenarioId: 'complete', label: '完整载人构型', config: { rocket: complete } },
    { scenarioId: 'empty', label: '空推进库存的额定工况', config: { rocket: { ...complete, loadMode: 'custom', engineFuelAmount: 0, modules: complete.modules.map((module) => ({ ...module, loadAmount: 0 })) } } },
    { scenarioId: 'autopilot', label: '驾驶维护失效', config: { rocket: { ...complete, pilotMode: 'autopilot', pilotSkill: 10 } } },
    { scenarioId: 'robot', label: '机器人主驾驶', config: { rocket: robot } },
    { scenarioId: 'robot-empty', label: '机器人数据库耗尽', config: { rocket: { ...robot, loadMode: 'custom', modules: robot.modules.map((module) => module.moduleId === 'RoboPilotModule' ? { ...module, loadAmount: 0 } : module) } } },
    { scenarioId: 'temporary-control', label: '任务控制临时加成', config: { rocket: { ...complete, missionControl: true } } },
    { scenarioId: 'exhaust-recovery', label: '起降尾气与热量回收', config: { rocket: { ...complete, exhaustRecovery: true } } },
    { scenarioId: 'invalid-load', label: '超容量装载的构型诊断', config: { rocket: { ...complete, loadMode: 'custom',
      ...(engine?.fuelCapacity ? { engineFuelAmount: engine.fuelCapacity + 1 } : {
        modules: complete.modules.map((module) => module.moduleId === 'LiquidFuelTankCluster' ? { ...module, loadAmount: module.loadAmount + 1 } : module),
      }),
    } } },
    { scenarioId: 'robot-assist-tail', label: '辅助机器人数据库尾量', config: { rocket: { ...complete, loadMode: 'custom', modules: [
      { ...createRocketModuleInstance('RoboPilotModule', 'assist'), loadAmount: 2 }, ...complete.modules,
    ] } } },
  ];
  if (engine?.requiresOxidizer) variants.push(
    { scenarioId: 'fertilizer', label: '肥料氧化剂', config: { rocket: { ...complete, oxidizerId: 'Fertilizer' } } },
    { scenarioId: 'liquid-oxygen', label: '液氧及液态氧化剂舱', config: { rocket: { ...complete, oxidizerId: 'LiquidOxygen', modules: complete.modules.map((module) => module.moduleId === 'SmallOxidizerTank' ? createRocketModuleInstance('OxidizerTankLiquidCluster', module.instanceId) : module) } } },
  );
  return variants;
}

function createRocketCalculationProvider(model: RocketEngineModel): CalculationProvider<RocketProviderConfig> {
  const requireIdentity = (identity: ProcessIdentity) => {
    if (identity.processId !== rocketProcessId(model.engine.id) || identity.entityId !== model.engine.id) {
      throw new Error(`Rocket engine model ${model.providerId} received another process identity`);
    }
  };
  return Object.freeze({
    id: model.providerId, version: ROCKET_CALCULATION_PROVIDER_VERSION,
    manifest: Object.freeze({ label: `${model.engine.name}巡航与起降回收`, owner: `calculation-provider/${model.providerId}`,
      maturity: 'native', evidencePolicy: Object.freeze({ mode: 'native-only' }) }),
    normalize: (raw: unknown) => {
      const config = normalizeRocketProviderConfig(raw, model.engine.id);
      if (config.rocket.engineId !== model.engine.id) throw new Error(`Rocket engine model ${model.providerId} received another engine configuration`);
      return config;
    },
    evaluate: (context: ProcessCalculationContext<RocketProviderConfig>) => {
      requireIdentity(context.identity);
      return evaluateRocket(context, model);
    },
    capabilities: (identity: ProcessIdentity) => {
      requireIdentity(identity);
      const complete = scenarios(identity).find((scenario) => scenario.scenarioId === 'complete')!.config;
      const recovery = { rocket: { ...complete.rocket, exhaustRecovery: true } };
      return [{ capabilityId: 'travel', label: '完整载人构型与起降回收', visibility: 'recommended' as const,
        config: recovery, expose: rocketPorts(recovery.rocket).outputs.map((port) => ({
          direction: 'output' as const, materialId: port.materialId, portKey: port.portKey,
        })) }];
    },
    scenarios: (identity: ProcessIdentity, base?: unknown) => {
      requireIdentity(identity);
      return scenarios(identity, base);
    },
  });
}

export const rocketCalculationProviders = Object.freeze(ROCKET_ENGINE_MODELS.map(createRocketCalculationProvider));
const providerById = new Map(rocketCalculationProviders.map((provider) => [provider.id, provider]));
export function rocketCalculationProviderForEngine(engineId: string): CalculationProvider<RocketProviderConfig> {
  return providerById.get(rocketProviderIdForEngine(engineId))!;
}
