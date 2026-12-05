import { nameOf } from '../../data/database';
import {
  MOO_BECKON_CYCLES,
  MOO_SONG_CHANCES,
  MOO_STANDARD_CAL,
  MOO_WELLFED_CAL,
  PUFT_PRINCE_SELF_WEIGHT,
  isMooRepro,
  isPuft,
  isPuftPrince,
  type CritterCalculationRecord,
} from '../../data/critterModel';
import { eggMassKg } from '../../data/itemUnitModel';
import { liveBySpecies } from '../../data/liveCritter';
import {
  add,
  asUnit,
  conditional,
  constant,
  derived,
  divide,
  fact,
  floor,
  input,
  maximum,
  minimum,
  multiply,
  nearest,
  quantity,
  round,
  subtract,
  type CalculationBinding,
  type CalculationValue,
  type ConditionBinding,
  type Expression,
} from '../../explain/core';
import {
  CalculationSession,
  createExplainedPort,
  type CalculatedQuantity,
  type ExplainedPort,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';
import type { CritterEggFlowCalculation } from './critterReproduction';

const SOURCE_GAME = 'critter.special.source.game-data';
const SOURCE_SETTING = 'critter.special.source.current-setting';
const SOURCE_RULE = 'critter.special.source.model-rule';

const CONDITION_PUFT_PRINCE_NEARBY = 'critter.special.condition.puft-prince-nearby';
const CONDITION_MOO_FED = 'critter.special.condition.moo-fed';
const CONDITION_MOO_SPACE = 'critter.special.condition.moo-space-access';
const CONDITION_MOO_MORPHS = 'critter.special.condition.moo-morphs';
const EPSILON = 1e-9;

type MetricRef = Readonly<{ metricId: string; quantity: CalculatedQuantity }>;
type SpecialBuild = Readonly<{
  metrics: readonly CalculatedQuantity[];
  ports: readonly ExplainedPort[];
  conditions: readonly ConditionBinding[];
}>;

class FormulaGraph {
  readonly metrics: CalculatedQuantity[] = [];
  readonly bindings: Record<string, CalculationBinding> = {};
  readonly conditions: Record<string, ConditionBinding> = {};

  constructor(readonly session: CalculationSession) {}

  fact(
    name: string,
    label: string,
    unitId: string,
    value: number,
    sourceId: typeof SOURCE_GAME | typeof SOURCE_SETTING | typeof SOURCE_RULE,
  ): string {
    const metricId = `critter.special.${name}`;
    this.session.registerMetric({
      id: metricId,
      label,
      unitId,
      kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact',
    });
    this.bindings[metricId] = fact(
      metricId,
      quantity(value, this.session.semantics.units.get(unitId)),
      sourceId,
    );
    return metricId;
  }

  condition(id: string, label: string, value: boolean): void {
    this.session.registerCondition({ id, label });
    this.conditions[id] = Object.freeze({ id, value, sourceId: SOURCE_SETTING });
  }

  formula(
    name: string,
    label: string,
    unitId: string,
    expression: Expression,
    digits = 6,
  ): MetricRef {
    const metricId = `critter.special.${name}`;
    const formulaId = `formula.${metricId}`;
    this.session.registerMetric({ id: metricId, label, unitId, kind: 'result' });
    this.session.formulas.register({
      id: formulaId,
      metricId,
      expression,
      outputUnitId: unitId,
      displayRounding: nearest(digits, digits === 2 ? '边值保留 2 位小数' : '计算展示保留 6 位小数'),
      ruleSourceId: SOURCE_RULE,
    });
    const trace = this.session.engine.evaluateFormula(formulaId, {
      values: this.bindings,
      conditions: this.conditions,
    });
    const calculated = this.session.fromTrace(trace);
    this.bindings[metricId] = derived(trace);
    this.metrics.push(calculated);
    return Object.freeze({ metricId, quantity: calculated });
  }
}

function registerSemantics(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('egg')) units.register({ id: 'egg', symbol: '个蛋', dimension: { event: 1 }, scale: 1 });
  if (!units.has('egg/critter')) units.register({ id: 'egg/critter', symbol: '个/只', dimension: { event: 1, entity: -1 }, scale: 1 });
  if (!units.has('egg/cycle/critter')) units.register({ id: 'egg/cycle/critter', symbol: '个/周期·只', dimension: { event: 1, time: -1, entity: -1 }, scale: 1 });
  if (!units.has('kg/egg')) units.register({ id: 'kg/egg', symbol: 'kg/个', dimension: { mass: 1, event: -1 }, scale: 1 });
  if (!units.has('live')) units.register({ id: 'live', symbol: '只活体', dimension: { event: 1 }, scale: 1 });
  if (!units.has('live/critter')) units.register({ id: 'live/critter', symbol: '只/只', dimension: { event: 1, entity: -1 }, scale: 1 });
  if (!units.has('live/cycle/critter')) units.register({ id: 'live/cycle/critter', symbol: '只/周期·只', dimension: { event: 1, time: -1, entity: -1 }, scale: 1 });
  if (!units.has('kg/live')) units.register({ id: 'kg/live', symbol: 'kg/只活体', dimension: { mass: 1, event: -1 }, scale: 1 });
  if (!units.has('critter/process')) units.register({ id: 'critter/process', symbol: '只/单位过程', dimension: { entity: 1, instance: -1 }, scale: 1 });
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前养殖设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '小动物专用生态规则', kind: 'model-rule' });
}

function hidden(session: CalculationSession, value: number, unitId = 'scalar'): Expression {
  return constant(quantity(value, session.semantics.units.get(unitId)), { visible: false });
}

function valueNumber(value: CalculationValue, unitId: string, session: CalculationSession): number {
  if (value.kind !== 'quantity') throw new Error(`Expected ${unitId}, received unknown`);
  const expected = session.semantics.units.get(unitId);
  return value.value * value.unit.scale / expected.scale;
}

function assertNear(label: string, value: CalculationValue, unitId: string, expected: number, session: CalculationSession): void {
  const actual = valueNumber(value, unitId, session);
  const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
  if (Math.abs(actual - expected) > 1e-9 * scale) {
    throw new Error(`${label} special evidence mismatch: ${actual} != ${expected}`);
  }
}

function commonReproductionGraph(graph: FormulaGraph, record: CritterCalculationRecord) {
  const calculation = record.reproduction;
  const lifecycle = calculation.input.lifecycle;
  const oneEgg = graph.fact('base.one-egg', '每只种群的一枚换代蛋', 'egg/critter', 1, SOURCE_RULE);
  const oneCritter = graph.fact('base.one-critter', '单位过程对应的小动物数量', 'critter/process', 1, SOURCE_RULE);
  const window1 = graph.fact('base.window-fed', '常态繁殖窗口', 'cycle', calculation.breedWindow1Cycles, SOURCE_RULE);
  const window2 = graph.fact('base.window-starving', '饿肚繁殖窗口', 'cycle', calculation.breedWindow2Cycles, SOURCE_RULE);
  const multiplier1 = graph.fact('base.multiplier-fed', '常态繁殖倍率', 'scalar', calculation.breedMultiplier, SOURCE_SETTING);
  const multiplier2 = graph.fact('base.multiplier-starving', '饿肚繁殖倍率', 'scalar', calculation.starvingBreedMultiplier, SOURCE_SETTING);
  const fertileCycles = graph.fact('base.fertility-cycle', '基础完成一枚蛋所需周期', 'cycle', calculation.input.fertileCycles, SOURCE_GAME);
  const lifeCycles = graph.fact('base.life', '实际完整换代周期', 'cycle', lifecycle.lifeCycles, SOURCE_RULE);
  const eggResidence = graph.fact('base.egg-residence', '蛋阶段驻留周期', 'cycle', lifecycle.eggResidenceCycles, SOURCE_RULE);
  const postHatchLife = graph.formula(
    'base.post-hatch-life',
    '孵化后的活体阶段周期',
    'cycle',
    subtract(input(lifeCycles), input(eggResidence)),
  );
  const breedWindow = graph.formula(
    'base.breed-window',
    '总繁殖窗口',
    'cycle',
    add(input(window1), input(window2)),
  );
  const fertility = graph.formula(
    'base.fertility-progress',
    '一生繁殖进度',
    'egg/critter',
    multiply(
      divide(add(multiply(input(window1), input(multiplier1)), multiply(input(window2), input(multiplier2))), input(fertileCycles)),
      input(oneEgg),
    ),
  );
  const eggsPerLife = graph.formula(
    'base.eggs-per-life',
    '一生完成的整枚蛋数',
    'egg/critter',
    round(input(fertility.metricId), floor(0, '只计完整繁殖进度')),
  );
  const grossRate = graph.formula(
    'base.gross-egg-rate',
    '基础毛产蛋率',
    'egg/cycle/critter',
    divide(input(eggsPerLife.metricId), input(lifeCycles)),
  );
  const replacementRate = graph.formula(
    'base.replacement-rate',
    '种群换代补充率',
    'egg/cycle/critter',
    divide(input(oneEgg), input(lifeCycles)),
  );
  assertNear('fertility progress', fertility.quantity.exact, 'egg/critter', calculation.fertilityProgress, graph.session);
  assertNear('eggs per life', eggsPerLife.quantity.exact, 'egg/critter', calculation.eggsPerLife, graph.session);
  assertNear('gross egg rate', grossRate.quantity.exact, 'egg/cycle/critter', calculation.grossEggsPerCycle, graph.session);
  assertNear('replacement rate', replacementRate.quantity.exact, 'egg/cycle/critter', calculation.replacementEggsPerCycle, graph.session);
  return Object.freeze({
    oneEgg,
    oneCritter,
    window1,
    multiplier1,
    fertileCycles,
    lifeCycles,
    postHatchLife,
    breedWindow,
    grossRate,
    replacementRate,
  });
}

function eggPort(
  graph: FormulaGraph,
  flow: CritterEggFlowCalculation,
  countRate: MetricRef,
  oneCritterMetricId: string,
): ExplainedPort {
  const flowName = `${flow.eggId}.${flow.direction}.${flow.role}`;
  const eggLabel = nameOf(flow.eggId);
  const mass = graph.fact(`${flowName}.mass`, `${eggLabel}单枚质量`, 'kg/egg', flow.eggMassKg, SOURCE_GAME);
  const solver = graph.formula(
    `${flowName}.mass-flow`,
    `${eggLabel}每秒质量流`,
    'g/second/process',
    asUnit(multiply(input(countRate.metricId), input(mass), input(oneCritterMetricId)), 'g/second/process'),
  );
  assertNear(`${flow.flowKey} count`, countRate.quantity.exact, 'egg/cycle/critter', flow.eggsPerCyclePerCritter, graph.session);
  assertNear(`${flow.flowKey} solver`, solver.quantity.exact, 'g/second/process', flow.solverRateGsPerCritter, graph.session);
  return createExplainedPort({
    portKey: `reproduction/${flow.flowKey}`,
    direction: flow.direction,
    materialId: flow.eggId,
    playerValue: countRate.quantity,
    solverCoefficient: solver.quantity,
    session: graph.session,
    display: { mode: 'coefficient', unitId: 'egg/cycle/critter', digits: 2 },
  });
}

function signedRate(
  graph: FormulaGraph,
  name: string,
  label: string,
  direction: 'input' | 'output',
  expression: Expression,
): MetricRef {
  const positive = direction === 'output'
    ? expression
    : multiply(hidden(graph.session, -1), expression);
  return graph.formula(
    name,
    label,
    'egg/cycle/critter',
    maximum(positive, hidden(graph.session, 0, 'egg/cycle/critter')),
    2,
  );
}

function buildPuft(
  graph: FormulaGraph,
  record: CritterCalculationRecord,
  legacyFlows: readonly CritterEggFlowCalculation[],
): ExplainedPort[] {
  const common = commonReproductionGraph(graph, record);
  const critterId = record.critterId;
  const selfEggId = record.reproduction.input.eggId;
  if (!selfEggId) throw new Error(`Puft ${critterId} has no self egg id`);
  graph.condition(CONDITION_PUFT_PRINCE_NEARBY, '房间内有活体贵族飞鱼', record.config.princeNearby === true);
  const princeChance = graph.fact(
    'puft.prince-self-probability',
    '贵族产贵族蛋概率',
    'scalar',
    PUFT_PRINCE_SELF_WEIGHT,
    SOURCE_GAME,
  );
  const net = isPuftPrince(critterId)
    ? graph.formula(
      'puft.self-net',
      '贵族蛋净额',
      'egg/cycle/critter',
      subtract(multiply(input(common.grossRate.metricId), input(princeChance)), input(common.replacementRate.metricId)),
    )
    : graph.formula(
      'puft.self-net',
      '当前邻接态本体蛋净额',
      'egg/cycle/critter',
      conditional(
        CONDITION_PUFT_PRINCE_NEARBY,
        subtract(input(common.grossRate.metricId), input(common.replacementRate.metricId)),
        multiply(hidden(graph.session, -1), input(common.replacementRate.metricId)),
      ),
    );

  const ports: ExplainedPort[] = [];
  for (const flow of legacyFlows) {
    const flowName = `puft.${flow.eggId}.${flow.direction}.${flow.role}`;
    let count: MetricRef;
    if (isPuftPrince(critterId) && flow.eggId === 'PuftEgg' && flow.direction === 'output') {
      count = graph.formula(
        `${flowName}.count`,
        `${nameOf(flow.eggId)}产出率`,
        'egg/cycle/critter',
        multiply(input(common.grossRate.metricId), subtract(hidden(graph.session, 1), input(princeChance))),
        2,
      );
    } else if (!isPuftPrince(critterId) && flow.eggId === 'PuftAlphaEgg' && flow.direction === 'output') {
      count = graph.formula(
        `${flowName}.count`,
        '贵族飞鱼蛋产出率',
        'egg/cycle/critter',
        conditional(
          CONDITION_PUFT_PRINCE_NEARBY,
          hidden(graph.session, 0, 'egg/cycle/critter'),
          input(common.grossRate.metricId),
        ),
        2,
      );
    } else if (flow.eggId === selfEggId) {
      count = signedRate(
        graph,
        `${flowName}.count`,
        `${nameOf(flow.eggId)}${flow.direction === 'output' ? '产出' : '补充'}率`,
        flow.direction,
        input(net.metricId),
      );
    } else {
      throw new Error(`Unsupported Puft egg route: ${critterId}/${flow.direction}/${flow.eggId}`);
    }
    ports.push(eggPort(graph, flow, count, common.oneCritter));
  }
  return ports;
}

function buildSeaHorse(
  graph: FormulaGraph,
  record: CritterCalculationRecord,
  legacyFlows: readonly CritterEggFlowCalculation[],
  unitLabel?: string,
): ExplainedPort[] {
  const common = commonReproductionGraph(graph, record);
  const allocation = record.ports.meta.fertilityMilking;
  const ports: ExplainedPort[] = [];
  let laidRate = common.grossRate;
  let milkFertility: MetricRef | undefined;

  if (allocation?.active) {
    const entryAge = graph.fact('seahorse.entry-age', '进入当前养殖区时的年龄', 'cycle', allocation.entryAgeCycles, SOURCE_SETTING);
    const maxAge = graph.fact('seahorse.max-age', '自然寿命', 'cycle', record.turnover.lifecycle.maxAgeCycles, SOURCE_GAME);
    const elderlyFraction = graph.fact('seahorse.elderly-fraction', '老年阶段起点比例', 'scalar', 0.9, SOURCE_GAME);
    const exitAge = graph.formula(
      'seahorse.exit-age',
      '离开当前养殖区时的年龄',
      'cycle',
      add(input(entryAge), input(common.postHatchLife.metricId)),
    );
    const elderlyThreshold = graph.formula(
      'seahorse.elderly-threshold',
      '老年阶段起点',
      'cycle',
      multiply(input(maxAge), input(elderlyFraction)),
    );
    const elderlyWindow = graph.formula(
      'seahorse.elderly-window',
      '老年强制产蛋窗口',
      'cycle',
      maximum(
        hidden(graph.session, 0, 'cycle'),
        minimum(
          input(common.breedWindow.metricId),
          subtract(input(exitAge.metricId), input(elderlyThreshold.metricId)),
        ),
      ),
    );
    const milkableWindow = graph.formula(
      'seahorse.milkable-window',
      '可挤奶繁殖窗口',
      'cycle',
      maximum(
        hidden(graph.session, 0, 'cycle'),
        subtract(input(common.breedWindow.metricId), input(elderlyWindow.metricId)),
      ),
    );
    const interval = graph.formula(
      'seahorse.fertility-interval',
      '当前完成一枚蛋所需周期',
      'cycle',
      divide(input(common.fertileCycles), input(common.multiplier1)),
    );
    const elderlyEggs = graph.formula(
      'seahorse.elderly-eggs',
      '老年窗口强制产蛋当量',
      'egg/critter',
      multiply(divide(input(elderlyWindow.metricId), input(interval.metricId)), input(common.oneEgg)),
    );
    const milkableEggs = graph.formula(
      'seahorse.milkable-eggs',
      '可挤奶窗口繁殖力当量',
      'egg/critter',
      multiply(divide(input(milkableWindow.metricId), input(interval.metricId)), input(common.oneEgg)),
    );
    const reservedEggs = graph.formula(
      'seahorse.reserved-eggs',
      '维持种群仍需预留的蛋当量',
      'egg/critter',
      maximum(
        hidden(graph.session, 0, 'egg/critter'),
        subtract(input(common.oneEgg), input(elderlyEggs.metricId)),
      ),
    );
    milkFertility = graph.formula(
      'seahorse.milk-fertility',
      '可转换为卵浆的繁殖力',
      'egg/critter',
      maximum(
        hidden(graph.session, 0, 'egg/critter'),
        subtract(input(milkableEggs.metricId), input(reservedEggs.metricId)),
      ),
    );
    const laidEggs = graph.formula(
      'seahorse.laid-eggs',
      '实际保留为蛋的繁殖力',
      'egg/critter',
      add(input(elderlyEggs.metricId), minimum(input(milkableEggs.metricId), input(reservedEggs.metricId))),
    );
    laidRate = graph.formula(
      'seahorse.laid-rate',
      '共享繁殖力池后的产蛋率',
      'egg/cycle/critter',
      divide(input(laidEggs.metricId), input(common.lifeCycles)),
    );
    assertNear('SeaHorse exit age', exitAge.quantity.exact, 'cycle', allocation.exitAgeCycles, graph.session);
    assertNear('SeaHorse elderly threshold', elderlyThreshold.quantity.exact, 'cycle', allocation.elderlyThresholdCycles, graph.session);
    assertNear('SeaHorse elderly window', elderlyWindow.quantity.exact, 'cycle', allocation.elderlyWindowCycles, graph.session);
    assertNear('SeaHorse milkable window', milkableWindow.quantity.exact, 'cycle', allocation.milkableWindowCycles, graph.session);
    assertNear('SeaHorse fertility interval', interval.quantity.exact, 'cycle', allocation.fertilityIntervalCycles, graph.session);
    assertNear('SeaHorse elderly eggs', elderlyEggs.quantity.exact, 'egg/critter', allocation.elderlyEggEquivalent, graph.session);
    assertNear('SeaHorse milkable eggs', milkableEggs.quantity.exact, 'egg/critter', allocation.milkableEggEquivalent, graph.session);
    assertNear('SeaHorse reserved eggs', reservedEggs.quantity.exact, 'egg/critter', allocation.reservedEggEquivalent, graph.session);
    assertNear('SeaHorse milk fertility', milkFertility.quantity.exact, 'egg/critter', allocation.milkedFertilityEquivalent, graph.session);
    assertNear('SeaHorse laid eggs', laidEggs.quantity.exact, 'egg/critter', allocation.laidEggEquivalent, graph.session);
    assertNear('SeaHorse laid rate', laidRate.quantity.exact, 'egg/cycle/critter', allocation.laidEggsPerCycle, graph.session);
  }

  const net = graph.formula(
    'seahorse.net-egg-rate',
    '共享繁殖力池后的蛋净额',
    'egg/cycle/critter',
    subtract(input(laidRate.metricId), input(common.replacementRate.metricId)),
  );
  for (const flow of legacyFlows) {
    const flowName = `seahorse.${flow.eggId}.${flow.direction}.${flow.role}`;
    const count = flow.role === 'self-gross'
      ? graph.formula(`${flowName}.count`, `${nameOf(flow.eggId)}毛产出率`, 'egg/cycle/critter', input(laidRate.metricId), 2)
      : flow.role === 'self-replacement'
        ? graph.formula(`${flowName}.count`, `${nameOf(flow.eggId)}换代补充率`, 'egg/cycle/critter', input(common.replacementRate.metricId), 2)
        : signedRate(
          graph,
          `${flowName}.count`,
          `${nameOf(flow.eggId)}${flow.direction === 'output' ? '产出' : '补充'}率`,
          flow.direction,
          input(net.metricId),
        );
    ports.push(eggPort(graph, flow, count, common.oneCritter));
  }

  if (
    allocation?.active
    && allocation.milkKgPerCycle > EPSILON
    && milkFertility
    && record.ports.meta.milkItem
  ) {
    const milkPort = record.ports.outputs.find((port) => port.materialId === record.ports.meta.milkItem);
    if (!milkPort) throw new Error('Active SeaHorse milking record has no milk output port');
    const kgPerEgg = graph.fact(
      'seahorse.milk-kg-per-egg',
      '一枚蛋当量可转换的卵浆质量',
      'kg/egg',
      allocation.milkKgPerEggEquivalent,
      SOURCE_GAME,
    );
    const milkRate = graph.formula(
      'seahorse.milk-rate',
      '卵浆每周期产量',
      'kg/cycle/critter',
      divide(multiply(input(milkFertility.metricId), input(kgPerEgg)), input(common.lifeCycles)),
    );
    const solver = graph.formula(
      'seahorse.milk-mass-flow',
      '卵浆每秒质量流',
      'g/second/process',
      asUnit(multiply(input(milkRate.metricId), input(common.oneCritter)), 'g/second/process'),
    );
    assertNear('SeaHorse milk rate', milkRate.quantity.exact, 'kg/cycle/critter', allocation.milkKgPerCycle, graph.session);
    assertNear('SeaHorse milk solver', solver.quantity.exact, 'g/second/process', milkPort.rate, graph.session);
    const player = projectPlayerFlowValue({
      session: graph.session,
      key: 'critter.special.seahorse.milk-player',
      label: '卵浆产出量',
      materialId: milkPort.materialId,
      unitLabel,
      solverCoefficient: solver.quantity,
    });
    graph.metrics.push(player);
    ports.push(createExplainedPort({
      portKey: `special/seahorse/output/${milkPort.materialId}`,
      direction: 'output',
      materialId: milkPort.materialId,
      playerValue: player,
      solverCoefficient: solver.quantity,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(milkPort.materialId, unitLabel) },
      session: graph.session,
    }));
  }
  return ports;
}

function buildMoo(
  graph: FormulaGraph,
  record: CritterCalculationRecord,
  unitLabel?: string,
): ExplainedPort[] {
  const oneCritter = graph.fact('moo.one-critter', '单位过程对应的小动物数量', 'critter/process', 1, SOURCE_RULE);
  const lifeCycles = graph.fact('moo.life', '实际完整换代周期', 'cycle', record.ports.meta.lifeCycles, SOURCE_RULE);
  const window1 = graph.fact('moo.window-fed', '常态召唤累计窗口', 'cycle', record.reproduction.breedWindow1Cycles, SOURCE_RULE);
  const window2 = graph.fact('moo.window-starving', '饿肚召唤累计窗口', 'cycle', record.reproduction.breedWindow2Cycles, SOURCE_RULE);
  const breedWindow = graph.formula(
    'moo.beckon-window',
    '陨石召唤累计窗口',
    'cycle',
    add(input(window1), input(window2)),
  );
  graph.condition(CONDITION_MOO_FED, '当前喂食', record.config.fed);
  graph.condition(CONDITION_MOO_SPACE, '可看见太空', record.config.spaceAccess !== false);
  graph.condition(CONDITION_MOO_MORPHS, '拆分海牛变种', record.config.considerMorphs === true);
  const metabolism = graph.fact('moo.metabolism', '当前成年体代谢倍率', 'scalar', record.ports.meta.metabolismMul, SOURCE_SETTING);
  const standardCalories = graph.fact('moo.standard-calories', '标准每周期卡路里', 'kcal/cycle/critter', MOO_STANDARD_CAL, SOURCE_GAME);
  const wellFedCalories = graph.fact('moo.well-fed-calories', '维持欢迎状态所需卡路里', 'kcal/cycle/critter', MOO_WELLFED_CAL, SOURCE_GAME);
  const beckonCycles = graph.fact('moo.beckon-cycles', '满欢迎状态完成一次召唤所需周期', 'cycle', MOO_BECKON_CYCLES, SOURCE_GAME);
  const oneLive = graph.fact('moo.one-live', '每只种群的一只换代活体', 'live/critter', 1, SOURCE_RULE);
  const beckonFactor = graph.formula(
    'moo.beckon-factor',
    '陨石召唤进度倍率',
    'scalar',
    conditional(
      CONDITION_MOO_FED,
      conditional(
        CONDITION_MOO_SPACE,
        minimum(hidden(graph.session, 1), multiply(input(metabolism), divide(input(standardCalories), input(wellFedCalories)))),
        hidden(graph.session, 0),
      ),
      hidden(graph.session, 0),
    ),
  );
  const progress = graph.formula(
    'moo.beckon-progress',
    '占栏期间累计召唤进度',
    'scalar',
    divide(multiply(input(breedWindow.metricId), input(beckonFactor.metricId)), input(beckonCycles)),
  );
  const callsPerLife = graph.formula(
    'moo.calls-per-life',
    '占栏期间完成的整次召唤',
    'live/critter',
    multiply(round(input(progress.metricId), floor(0, '只计完成的召唤')), input(oneLive)),
  );
  const grossRate = graph.formula(
    'moo.gross-live-rate',
    '陨石召唤活体毛产率',
    'live/cycle/critter',
    divide(input(callsPerLife.metricId), input(lifeCycles)),
  );
  const replacementRate = graph.formula(
    'moo.replacement-live-rate',
    '种群换代活体率',
    'live/cycle/critter',
    divide(input(oneLive), input(lifeCycles)),
  );
  assertNear('Moo beckon factor', beckonFactor.quantity.exact, 'scalar', record.ports.meta.mooBeckonFactor, graph.session);
  assertNear('Moo calls per life', callsPerLife.quantity.exact, 'live/critter', record.ports.meta.eggsPerLife, graph.session);
  assertNear('Moo gross live rate', grossRate.quantity.exact, 'live/cycle/critter', record.ports.meta.laidPerCycle, graph.session);

  const ports: ExplainedPort[] = [];
  const chances = MOO_SONG_CHANCES[record.critterId];
  for (const chance of chances) {
    const live = liveBySpecies(chance.species);
    if (!live) continue;
    const sourcePort = record.ports.outputs.find((port) => port.materialId === live.liveId);
    if (!sourcePort) continue;
    const isSelf = chance.species === record.critterId;
    const probability = graph.fact(
      `moo.${chance.species}.probability`,
      `${nameOf(live.liveId)}召唤概率`,
      'scalar',
      chance.weight,
      SOURCE_GAME,
    );
    const effectiveProbability = graph.formula(
      `moo.${chance.species}.effective-probability`,
      `${nameOf(live.liveId)}当前计入概率`,
      'scalar',
      conditional(
        CONDITION_MOO_MORPHS,
        input(probability),
        hidden(graph.session, isSelf ? 1 : 0),
      ),
    );
    const countRate = graph.formula(
      `moo.${chance.species}.surplus-rate`,
      `${nameOf(live.liveId)}可外送活体率`,
      'live/cycle/critter',
      isSelf
        ? maximum(
          hidden(graph.session, 0, 'live/cycle/critter'),
          subtract(multiply(input(grossRate.metricId), input(effectiveProbability.metricId)), input(replacementRate.metricId)),
        )
        : multiply(input(grossRate.metricId), input(effectiveProbability.metricId)),
      2,
    );
    const mass = graph.fact(
      `moo.${chance.species}.mass`,
      `${nameOf(live.liveId)}单只质量当量`,
      'kg/live',
      live.dropKg,
      SOURCE_GAME,
    );
    const solver = graph.formula(
      `moo.${chance.species}.mass-flow`,
      `${nameOf(live.liveId)}每秒质量流`,
      'g/second/process',
      asUnit(multiply(input(countRate.metricId), input(mass), input(oneCritter)), 'g/second/process'),
    );
    assertNear(`${chance.species} live solver`, solver.quantity.exact, 'g/second/process', sourcePort.rate, graph.session);
    const player = projectPlayerFlowValue({
      session: graph.session,
      key: `critter.special.moo.${chance.species}.player`,
      label: `${nameOf(live.liveId)}产出量`,
      materialId: live.liveId,
      unitLabel,
      solverCoefficient: solver.quantity,
    });
    graph.metrics.push(player);
    ports.push(createExplainedPort({
      portKey: `special/moo/output/${live.liveId}`,
      direction: 'output',
      materialId: live.liveId,
      playerValue: player,
      solverCoefficient: solver.quantity,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(live.liveId, unitLabel) },
      session: graph.session,
    }));
  }
  return ports;
}

export function buildCritterSpecialEvidence(args: Readonly<{
  session: CalculationSession;
  record: CritterCalculationRecord;
  legacyEggFlows: readonly CritterEggFlowCalculation[];
  unitLabel?: string;
}>): SpecialBuild {
  registerSemantics(args.session);
  const graph = new FormulaGraph(args.session);
  let ports: ExplainedPort[] = [];
  if (isPuft(args.record.critterId)) {
    ports = buildPuft(graph, args.record, args.legacyEggFlows);
  } else if (isMooRepro(args.record.critterId)) {
    ports = buildMoo(graph, args.record, args.unitLabel);
  } else if (args.record.reproduction.specialCase === 'fertility-milking') {
    ports = buildSeaHorse(graph, args.record, args.legacyEggFlows, args.unitLabel);
  } else if (args.record.reproduction.specialCase !== 'no-egg') {
    throw new Error(`Unsupported native critter special case: ${args.record.reproduction.specialCase}`);
  }
  return Object.freeze({
    metrics: Object.freeze([...graph.metrics]),
    ports: Object.freeze(ports),
    conditions: Object.freeze(Object.values(graph.conditions)),
  });
}
