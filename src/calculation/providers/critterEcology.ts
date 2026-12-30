import { critters, nameOf } from '../../data/database';
import {
  CHAMELEON_CHLORINE_KG_PER_CYCLE,
  CRAB_MOLT,
  DIVERGENT_TENDING_VISITS_PER_CYCLE,
  FEEDER_MATERIAL,
  GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE,
  MILKABLE,
  MILK_FEEDER_KG_PER_CYCLE,
  MOSQUITO_BITE_VISITS_PROVIDED_PER_CYCLE,
  MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE,
  MUCUS_DRY_LAND_BONUS,
  MUCUS_KG_PER_CYCLE,
  PACU_CLEANER_PURIFICATION_KG_PER_CYCLE,
  PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE,
  SEAL_TREE_SEEDS_PER_CYCLE,
  SNAIL_MOLT,
  critterFoodRow,
  critterPorts,
  critterShearSpec,
  critterTurnoverCalculation,
  isBeeHive,
  isChameleon,
  isMoltingCrab,
  isGlom,
  isPacuCleaner,
  isSeal,
  isSnail,
  mucusMul,
  type CritterPort,
  type CritterPorts,
  type CritterTurnoverCalculation,
} from '../../data/critterModel';
import {
  GRUBGRUB_TENDING_ID,
  MOSQUITO_BITE_ID,
  SWEETLE_TENDING_ID,
} from '../../data/virtualResources';
import type { CritterConfig } from '../../types';
import { averageHappinessEffect } from '../../data/critterHappinessCycle';
import {
  add,
  asUnit,
  constant,
  divide,
  fact,
  input,
  minimum,
  multiply,
  nearest,
  quantitiesNear,
  quantity,
  subtract,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import {
  CalculationSession,
  createExplainedPort,
  type CalculatedQuantity,
  type ExplainedPort,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

/**
 * Native evidence projection for every critter material port except the
 * dedicated reproduction routes handled by critterReproduction.ts.
 *
 * The old solver and this projector both read the same `critterPorts` and
 * lifecycle records. Every emitted formula is shadow-checked against the
 * exact coefficient that the graph solver receives.
 */

const SOURCE_GAME = 'critter.ecology.source.game-data';
const SOURCE_SETTING = 'critter.ecology.source.current-setting';
const SOURCE_RULE = 'critter.ecology.source.model-rule';

const KG_CYCLE_TO_GS = 1000 / 600;
const EPSILON = 1e-9;

type Direction = 'input' | 'output';
type FactSource = typeof SOURCE_GAME | typeof SOURCE_SETTING | typeof SOURCE_RULE;

type FormulaFact = Readonly<{
  name: string;
  label: string;
  unitId: string;
  value: number;
  sourceId: FactSource;
}>;

type EcologyBuild = Readonly<{
  metrics: readonly CalculatedQuantity[];
  ports: readonly ExplainedPort[];
  recipePortBySource: ReadonlyMap<CritterPort, ExplainedPort>;
}>;

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= EPSILON * scale;
}

function slug(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]+/g, '-');
}

function hiddenScalar(session: CalculationSession, value: number): Expression {
  return constant(quantity(value, session.semantics.units.get('scalar')), { visible: false });
}

function formulaQuantity(args: Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  outputUnitId: string;
  facts: readonly FormulaFact[];
  expression: (metricIds: Readonly<Record<string, string>>) => Expression;
}>): CalculatedQuantity {
  const ids: Record<string, string> = {};
  const values: Record<string, CalculationBinding> = {};
  for (const item of args.facts) {
    const metricId = `${args.prefix}.fact.${item.name}`;
    ids[item.name] = metricId;
    args.session.registerMetric({
      id: metricId,
      label: item.label,
      unitId: item.unitId,
      kind: item.sourceId === SOURCE_SETTING ? 'setting' : 'fact',
    });
    values[metricId] = fact(
      metricId,
      quantity(item.value, args.session.semantics.units.get(item.unitId)),
      item.sourceId,
    );
  }
  const metricId = `${args.prefix}.solver`;
  const formulaId = `formula.${metricId}`;
  args.session.registerMetric({ id: metricId, label: args.label, unitId: args.outputUnitId, kind: 'result' });
  args.session.formulas.register({
    id: formulaId,
    metricId,
    expression: args.expression(ids),
    outputUnitId: args.outputUnitId,
    displayRounding: nearest(6, '每秒质量流显示保留 6 位小数'),
    ruleSourceId: SOURCE_RULE,
  });
  return args.session.fromTrace(args.session.engine.evaluateFormula(formulaId, { values }));
}

function critterPerProcessFact(): FormulaFact {
  return {
    name: 'one-critter',
    label: '单位过程对应的小动物数量',
    unitId: 'critter/process',
    value: 1,
    sourceId: SOURCE_RULE,
  };
}

function massPerCycleFormula(args: Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  baseName: string;
  baseLabel: string;
  baseKgPerCycle: number;
  scalarFacts?: readonly FormulaFact[];
}>): CalculatedQuantity {
  const scalarFacts = args.scalarFacts ?? [];
  return formulaQuantity({
    session: args.session,
    prefix: args.prefix,
    label: args.label,
    outputUnitId: 'g/second/process',
    facts: [
      {
        name: args.baseName,
        label: args.baseLabel,
        unitId: 'kg/cycle/critter',
        value: args.baseKgPerCycle,
        sourceId: SOURCE_GAME,
      },
      ...scalarFacts,
      critterPerProcessFact(),
    ],
    expression: (ids) => asUnit(multiply(
      input(ids[args.baseName]),
      ...scalarFacts.map((item) => input(ids[item.name])),
      input(ids['one-critter']),
    ), 'g/second/process'),
  });
}

function feedFormula(args: Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  baseLabel: string;
  baseKgPerCycle: number;
  ports: CritterPorts;
}>): CalculatedQuantity {
  return formulaQuantity({
    session: args.session,
    prefix: args.prefix,
    label: args.label,
    outputUnitId: 'g/second/process',
    facts: [
      {
        name: 'adult-rate',
        label: args.baseLabel,
        unitId: 'kg/cycle/critter',
        value: args.baseKgPerCycle,
        sourceId: SOURCE_GAME,
      },
      {
        name: 'adult-metabolism',
        label: '当前成年体代谢倍率',
        unitId: 'scalar',
        value: args.ports.meta.metabolismMul,
        sourceId: SOURCE_SETTING,
      },
      {
        name: 'adult-share',
        label: '完整生命周期中的成年体占比',
        unitId: 'scalar',
        value: args.ports.meta.popAdultsPerCount,
        sourceId: SOURCE_RULE,
      },
      {
        name: 'baby-share',
        label: '完整生命周期中的幼崽占比',
        unitId: 'scalar',
        value: args.ports.meta.popBabiesPerCount,
        sourceId: SOURCE_RULE,
      },
      {
        name: 'baby-metabolism',
        label: '幼崽相对成年体的代谢倍率',
        unitId: 'scalar',
        value: 0.1,
        sourceId: SOURCE_GAME,
      },
      critterPerProcessFact(),
    ],
    expression: (ids) => asUnit(multiply(
      input(ids['adult-rate']),
      input(ids['adult-metabolism']),
      add(input(ids['adult-share']), multiply(input(ids['baby-metabolism']), input(ids['baby-share']))),
      input(ids['one-critter']),
    ), 'g/second/process'),
  });
}

function milkGrossExpression(
  session: CalculationSession,
  ids: Readonly<Record<string, string>>,
): Expression {
  return multiply(
    input(ids['full-output']),
    minimum(
      hiddenScalar(session, 1),
      divide(input(ids['adult-metabolism']), input(ids['full-coverage-metabolism'])),
    ),
    input(ids['adult-share']),
  );
}

function calorieMilkFormula(args: Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  baseKgPerCycle: number;
  ports: CritterPorts;
  direction: Direction;
  drinkKgPerCycle?: number;
}>): CalculatedQuantity {
  const facts: FormulaFact[] = [
    {
      name: 'full-output',
      label: '满覆盖时的挤奶产量',
      unitId: 'kg/cycle/critter',
      value: args.baseKgPerCycle,
      sourceId: SOURCE_GAME,
    },
    {
      name: 'adult-metabolism',
      label: '当前成年体代谢倍率',
      unitId: 'scalar',
      value: args.ports.meta.metabolismMul,
      sourceId: SOURCE_SETTING,
    },
    {
      name: 'full-coverage-metabolism',
      label: '维持满挤奶覆盖所需代谢倍率',
      unitId: 'scalar',
      value: 0.9,
      sourceId: SOURCE_GAME,
    },
    {
      name: 'adult-share',
      label: '完整生命周期中的成年体占比',
      unitId: 'scalar',
      value: args.ports.meta.popAdultsPerCount,
      sourceId: SOURCE_RULE,
    },
    {
      name: 'live-share',
      label: '完整生命周期中的活体占比',
      unitId: 'scalar',
      value: args.ports.meta.popAdultsPerCount + args.ports.meta.popBabiesPerCount,
      sourceId: SOURCE_RULE,
    },
  ];
  if (args.drinkKgPerCycle != null) {
    facts.push({
      name: 'drink',
      label: '直饮器每周期消耗',
      unitId: 'kg/cycle/critter',
      value: args.drinkKgPerCycle,
      sourceId: SOURCE_GAME,
    });
  }
  facts.push(critterPerProcessFact());
  return formulaQuantity({
    session: args.session,
    prefix: args.prefix,
    label: args.label,
    outputUnitId: 'g/second/process',
    facts,
    expression: (ids) => {
      const gross = milkGrossExpression(args.session, ids);
      const net = args.drinkKgPerCycle == null
        ? gross
        : args.direction === 'output'
          ? subtract(gross, multiply(input(ids['drink']), input(ids['live-share'])))
          : subtract(multiply(input(ids['drink']), input(ids['live-share'])), gross);
      return asUnit(multiply(net, input(ids['one-critter'])), 'g/second/process');
    },
  });
}

function directSolver(args: Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  rate: number;
  sourceId?: FactSource;
}>): CalculatedQuantity {
  const metricId = `${args.prefix}.solver`;
  args.session.registerMetric({ id: metricId, label: args.label, unitId: 'g/second/process', kind: 'fact' });
  return args.session.direct(
    metricId,
    quantity(args.rate, args.session.semantics.units.get('g/second/process')),
    args.sourceId ?? SOURCE_GAME,
  );
}

function assertPortParity(port: CritterPort, solver: CalculatedQuantity, label: string): void {
  if (solver.exact.kind !== 'quantity') throw new Error(`${label} unexpectedly produced an unknown value`);
  const expected = quantity(port.rate, solver.exact.unit);
  if (!quantitiesNear(solver.exact, expected)) {
    throw new Error(`${label} shadow mismatch: ${solver.exact.value} != ${port.rate}`);
  }
}

function matchingTurnoverDrop(turnover: CritterTurnoverCalculation, port: CritterPort) {
  return turnover.drops.find((drop) => (
    drop.outputMaterialId === port.materialId
    && near(drop.outputKgPerCycle * KG_CYCLE_TO_GS, port.rate)
  ));
}

function fixedPerCycleFormula(args: Readonly<{
  session: CalculationSession;
  prefix: string;
  label: string;
  factLabel: string;
  kgPerCycle: number;
  activeShare?: number;
}>): CalculatedQuantity {
  return massPerCycleFormula({
    session: args.session,
    prefix: args.prefix,
    label: args.label,
    baseName: 'per-cycle-rate',
    baseLabel: args.factLabel,
    baseKgPerCycle: args.kgPerCycle,
    scalarFacts: args.activeShare == null ? [] : [{
      name: 'live-share',
      label: '完整生命周期中的活体占比',
      unitId: 'scalar',
      value: args.activeShare,
      sourceId: SOURCE_RULE,
    }],
  });
}

function buildOnePort(args: Readonly<{
  session: CalculationSession;
  critterId: string;
  config: CritterConfig;
  legacy: CritterPorts;
  turnover: CritterTurnoverCalculation;
  direction: Direction;
  port: CritterPort;
  index: number;
  unitLabel?: string;
}>): Readonly<{
  metrics: readonly CalculatedQuantity[];
  port: ExplainedPort;
}> {
  const { session, critterId, config, legacy, direction, port, index } = args;
  const materialLabel = nameOf(port.materialId);
  const verb = direction === 'input' ? '消耗' : '产出';
  const prefix = `critter.ecology.${direction}.${slug(port.materialId)}.${index}`;
  const label = `${materialLabel}${verb}每秒质量流`;
  const critter = critters.find((candidate) => candidate.id === critterId);
  const crabMolt = CRAB_MOLT[critterId];

  const food = legacy.meta.foodPorts.find((entry) => (
    direction === 'input' ? entry.inPort === port : entry.outPort === port
  ));
  const shearFromFood = direction === 'output'
    ? legacy.meta.foodPorts.find((entry) => entry.extraOutputs?.includes(port))
    : undefined;
  let solver: CalculatedQuantity | undefined;

  if (
    port.materialId === SWEETLE_TENDING_ID
    || port.materialId === GRUBGRUB_TENDING_ID
    || port.materialId === MOSQUITO_BITE_ID
  ) {
    // One virtual kg represents one visit. Both life stages provide
    // the same service, independent of diet and adult metabolism.
    const visits = port.materialId !== MOSQUITO_BITE_ID
      ? DIVERGENT_TENDING_VISITS_PER_CYCLE
      : direction === 'output'
        ? MOSQUITO_BITE_VISITS_PROVIDED_PER_CYCLE
        : MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE;
    solver = formulaQuantity({
      session, prefix, label,
      outputUnitId: 'g/second/process',
      facts: [
        { name: 'visits-per-cycle', label: '每只活体每周期的次数', unitId: 'kg/cycle/critter',
          value: visits, sourceId: SOURCE_RULE },
        { name: 'adult-share', label: '完整生命周期中的成年体占比', unitId: 'scalar',
          value: legacy.meta.popAdultsPerCount, sourceId: SOURCE_RULE },
        { name: 'baby-share', label: '完整生命周期中的幼崽占比', unitId: 'scalar',
          value: legacy.meta.popBabiesPerCount, sourceId: SOURCE_RULE },
        critterPerProcessFact(),
      ],
      expression: ids => asUnit(multiply(
        input(ids['visits-per-cycle']),
        add(input(ids['adult-share']), input(ids['baby-share'])),
        input(ids['one-critter']),
      ), 'g/second/process'),
    });
  } else if (isBeeHive(critterId)) {
    solver = directSolver({ session, prefix, label, rate: port.rate });
  } else if (isGlom(critterId) && direction === 'output' && port.materialId === 'ContaminatedOxygen') {
    solver = fixedPerCycleFormula({
      session,
      prefix,
      label,
      factLabel: '每只疫病章鱼每周期排出的污染氧',
      kgPerCycle: GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE,
    });
  } else if (food) {
    const row = critterFoodRow(critter, food.foodId);
    const base = direction === 'input' ? row?.eatKg : row?.produceKg;
    if (base == null) throw new Error(`Missing diet row for ${critterId}/${food.foodId}`);
    solver = feedFormula({
      session,
      prefix,
      label,
      baseLabel: direction === 'input'
        ? `${nameOf(food.foodId)}成年体基础进食量`
        : `${materialLabel}成年体基础排出量`,
      baseKgPerCycle: base,
      ports: legacy,
    });
  } else if (direction === 'output' && (shearFromFood || legacy.meta.shearItem === port.materialId)) {
    const spec = critterShearSpec(critterId);
    if (!spec) throw new Error(`Missing shear specification for ${critterId}`);
    const continuousSeaTurtle = critterId === 'SeaTurtle' && !legacy.meta.culled;
    solver = formulaQuantity({
      session,
      prefix,
      label,
      outputUnitId: 'g/second/process',
      facts: [
        {
          name: 'drop',
          label: '每次修剪掉落量',
          unitId: 'kg/critter',
          value: spec.dropMassKg,
          sourceId: SOURCE_GAME,
        },
        ...(continuousSeaTurtle ? [{
          name: 'interval',
          label: '当前修剪生长周期',
          unitId: 'cycle',
          value: legacy.meta.shearGrowthCycles ?? spec.growthCycles,
          sourceId: SOURCE_RULE as FactSource,
        }, {
          name: 'adult-share',
          label: '完整生命周期中的成年体占比',
          unitId: 'scalar',
          value: legacy.meta.popAdultsPerCount,
          sourceId: SOURCE_RULE as FactSource,
        }] : [
          {
            name: 'events',
            label: '本次占栏内可修剪次数',
            unitId: 'scalar',
            value: legacy.meta.shearsPerLife,
            sourceId: SOURCE_RULE as FactSource,
          },
          {
            name: 'residence',
            label: '实际完整换代周期',
            unitId: 'cycle',
            value: legacy.meta.lifeCycles,
            sourceId: SOURCE_RULE as FactSource,
          },
        ]),
        critterPerProcessFact(),
      ],
      expression: (ids) => asUnit(multiply(
        continuousSeaTurtle
          ? multiply(divide(input(ids.drop), input(ids.interval)), input(ids['adult-share']))
          : divide(multiply(input(ids.drop), input(ids.events)), input(ids.residence)),
        input(ids['one-critter']),
      ), 'g/second/process'),
    });
  } else if (
    config.feeder
    && legacy.meta.milkItem === FEEDER_MATERIAL[config.feeder]
    && port.materialId === legacy.meta.milkItem
    && MILKABLE[critterId]?.mode === 'calorie'
  ) {
    solver = calorieMilkFormula({
      session,
      prefix,
      label,
      baseKgPerCycle: MILKABLE[critterId].perCycleKg ?? 0,
      ports: legacy,
      direction,
      drinkKgPerCycle: MILK_FEEDER_KG_PER_CYCLE,
    });
  } else if (direction === 'input' && config.feeder && port.materialId === FEEDER_MATERIAL[config.feeder]) {
    solver = fixedPerCycleFormula({
      session,
      prefix,
      label,
      factLabel: '每只小动物每周期的直饮器用量',
      kgPerCycle: MILK_FEEDER_KG_PER_CYCLE,
      activeShare: legacy.meta.popAdultsPerCount + legacy.meta.popBabiesPerCount,
    });
  } else if (
    critterId === 'ParrotFish'
    && direction === 'input'
    && config.happyMods?.freshAir === true
    && port.materialId === 'Oxygen'
  ) {
    solver = fixedPerCycleFormula({
      session,
      prefix,
      label,
      factLabel: '每只灯喙鱼每周期呼吸的新鲜氧气',
      kgPerCycle: PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE,
      activeShare: legacy.meta.popAdultsPerCount + legacy.meta.popBabiesPerCount,
    });
  } else if (isChameleon(critterId) && direction === 'output' && port.materialId === 'ChlorineGas') {
    solver = feedFormula({
      session,
      prefix,
      label,
      baseLabel: '满代谢时每周期氯气排放量',
      baseKgPerCycle: CHAMELEON_CHLORINE_KG_PER_CYCLE,
      ports: legacy,
    });
  } else if (
    isPacuCleaner(critterId)
    && legacy.meta.pacuCleanerPurificationEnabled
    && ((direction === 'input' && port.materialId === 'DirtyWater') || (direction === 'output' && port.materialId === 'Water'))
  ) {
    solver = massPerCycleFormula({
      session,
      prefix,
      label,
      baseName: 'live-rate',
      baseLabel: '每只活体每周期的净化量',
      baseKgPerCycle: PACU_CLEANER_PURIFICATION_KG_PER_CYCLE,
      scalarFacts: [{
        name: 'live-share',
        label: '完整生命周期中的活体占比',
        unitId: 'scalar',
        value: legacy.meta.popAdultsPerCount + legacy.meta.popBabiesPerCount,
        sourceId: SOURCE_RULE,
      }],
    });
  } else if (isSeal(critterId) && direction === 'output' && port.materialId === 'SpaceTreeSeed') {
    solver = feedFormula({
      session,
      prefix,
      label,
      baseLabel: '满代谢时每周期的种子质量当量',
      baseKgPerCycle: SEAL_TREE_SEEDS_PER_CYCLE,
      ports: legacy,
    });
  } else if (direction === 'output' && legacy.meta.milkItem === port.materialId) {
    const milk = MILKABLE[critterId];
    if (milk?.mode === 'fertility') {
      throw new Error('SeaHorse fertility milk port must be covered by critterSpecialEvidence');
    }
    if (!milk || milk.mode !== 'calorie') throw new Error(`Missing milk specification for ${critterId}`);
    solver = calorieMilkFormula({
      session,
      prefix,
      label,
      baseKgPerCycle: milk.perCycleKg ?? 0,
      ports: legacy,
      direction,
    });
  } else if (isSnail(critterId) && direction === 'output' && port.materialId === 'Mucus') {
    solver = formulaQuantity({
      session,
      prefix,
      label,
      outputUnitId: 'g/second/process',
      facts: [
        { name: 'base', label: '水中每周期粘蛋白产量', unitId: 'kg/cycle/critter', value: MUCUS_KG_PER_CYCLE, sourceId: SOURCE_GAME },
        { name: 'habitat-bonus', label: '当前栖息地额外产量', unitId: 'kg/cycle/critter', value: config.habitat === 'dryland' ? MUCUS_DRY_LAND_BONUS : 0, sourceId: SOURCE_SETTING },
        { name: 'status-multiplier', label: '野性与心情状态倍率', unitId: 'scalar', value: averageHappinessEffect(config, (happiness) => mucusMul(config.tame, happiness)), sourceId: SOURCE_RULE },
        { name: 'adult-share', label: '完整生命周期中的成年体占比', unitId: 'scalar', value: legacy.meta.popAdultsPerCount, sourceId: SOURCE_RULE },
        critterPerProcessFact(),
      ],
      expression: (ids) => asUnit(multiply(
        add(input(ids.base), input(ids['habitat-bonus'])),
        input(ids['status-multiplier']),
        input(ids['adult-share']),
        input(ids['one-critter']),
      ), 'g/second/process'),
    });
  } else if (isSnail(critterId) && direction === 'output' && port.materialId === legacy.meta.shellItem) {
    const shellKg = SNAIL_MOLT[critterId]?.kgPerCycle;
    if (shellKg == null) throw new Error(`Missing molt specification for ${critterId}`);
    solver = massPerCycleFormula({
      session,
      prefix,
      label,
      baseName: 'adult-output',
      baseLabel: '快乐且喂食时的成年体每周期蜕壳量',
      baseKgPerCycle: shellKg,
      scalarFacts: [{
        name: 'adult-share',
        label: '完整生命周期中的成年体占比',
        unitId: 'scalar',
        value: legacy.meta.popAdultsPerCount,
        sourceId: SOURCE_RULE,
      }],
    });
  } else if (
    isMoltingCrab(critterId)
    && direction === 'output'
    && port.materialId === crabMolt?.shellId
  ) {
    if (!crabMolt) throw new Error(`Missing crab molt specification for ${critterId}`);
    const periodicKgPerCycle = crabMolt.periodicKgPerCycle ?? 0;
    solver = formulaQuantity({
      session,
      prefix,
      label,
      outputUnitId: 'g/second/process',
      facts: [
        {
          name: 'death-shell',
          label: `每次死亡的${nameOf(crabMolt.shellId)}掉落量`,
          unitId: 'kg/critter',
          value: legacy.meta.crabDeathShellPerCycleKg
            ? legacy.meta.crabDeathShellPerCycleKg * legacy.meta.lifeCycles
            : 0,
          sourceId: SOURCE_GAME,
        },
        {
          name: 'maturation-shell',
          label: `每只幼体成熟时的${nameOf(crabMolt.shellId)}掉落量`,
          unitId: 'kg/critter',
          value: crabMolt.maturationKg,
          sourceId: SOURCE_GAME,
        },
        {
          name: 'residence',
          label: '实际完整换代周期',
          unitId: 'cycle',
          value: legacy.meta.lifeCycles,
          sourceId: SOURCE_RULE,
        },
        ...(periodicKgPerCycle > 0 ? [
          {
            name: 'periodic-shell',
            label: '满足条件时成年体每周期脱壳量',
            unitId: 'kg/cycle/critter',
            value: periodicKgPerCycle,
            sourceId: SOURCE_GAME as FactSource,
          },
          {
            name: 'periodic-enabled',
            label: '快乐、喂食且位于非乙醇格',
            unitId: 'scalar',
            value: legacy.meta.crabPeriodicMoltEnabled ? 1 : 0,
            sourceId: SOURCE_SETTING as FactSource,
          },
          {
            name: 'adult-share',
            label: '完整生命周期中的成年体占比',
            unitId: 'scalar',
            value: legacy.meta.popAdultsPerCount,
            sourceId: SOURCE_RULE as FactSource,
          },
        ] : []),
        critterPerProcessFact(),
      ],
      expression: (ids) => asUnit(multiply(
        periodicKgPerCycle > 0
          ? add(
            divide(
              add(input(ids['death-shell']), input(ids['maturation-shell'])),
              input(ids.residence),
            ),
            multiply(
              input(ids['periodic-shell']),
              input(ids['periodic-enabled']),
              input(ids['adult-share']),
            ),
          )
          : divide(
            add(input(ids['death-shell']), input(ids['maturation-shell'])),
            input(ids.residence),
          ),
        input(ids['one-critter']),
      ), 'g/second/process'),
    });
  } else if (
    direction === 'output'
    && port.materialId === 'EggShell'
    && args.turnover.replacementEggShell
  ) {
    const replacement = args.turnover.replacementEggShell;
    solver = formulaQuantity({
      session,
      prefix,
      label,
      outputUnitId: 'g/second/process',
      facts: [
        {
          name: 'replacement-egg',
          label: '每次种群换代所需本体蛋',
          unitId: 'egg/critter',
          value: 1,
          sourceId: SOURCE_RULE,
        },
        {
          name: 'egg-mass',
          label: `${nameOf(replacement.eggId)}单枚质量`,
          unitId: 'kg/egg',
          value: replacement.eggMassKg,
          sourceId: SOURCE_GAME,
        },
        {
          name: 'shell-fraction',
          label: '孵化后蛋壳质量占比',
          unitId: 'scalar',
          value: replacement.shellFraction,
          sourceId: SOURCE_GAME,
        },
        {
          name: 'residence',
          label: '实际完整换代周期',
          unitId: 'cycle',
          value: legacy.meta.lifeCycles,
          sourceId: SOURCE_RULE,
        },
        critterPerProcessFact(),
      ],
      expression: (ids) => asUnit(multiply(
        divide(
          multiply(
            input(ids['replacement-egg']),
            input(ids['egg-mass']),
            input(ids['shell-fraction']),
          ),
          input(ids.residence),
        ),
        input(ids['one-critter']),
      ), 'g/second/process'),
    });
  } else {
    const drop = direction === 'output' ? matchingTurnoverDrop(args.turnover, port) : undefined;
    if (drop) {
      solver = formulaQuantity({
        session,
        prefix,
        label,
        outputUnitId: 'g/second/process',
        facts: [
          {
            name: 'drop',
            label: drop.asLive ? '每次换代对应的活体质量当量' : '每只小动物的死亡掉落量',
            unitId: 'kg/critter',
            value: drop.outputKgPerTurnover,
            sourceId: SOURCE_GAME,
          },
          {
            name: 'residence',
            label: '实际完整换代周期',
            unitId: 'cycle',
            value: legacy.meta.lifeCycles,
            sourceId: SOURCE_RULE,
          },
          critterPerProcessFact(),
        ],
        expression: (ids) => asUnit(multiply(
          divide(input(ids.drop), input(ids.residence)),
          input(ids['one-critter']),
        ), 'g/second/process'),
      });
    }
  }

  if (!solver) {
    throw new Error(
      `Critter ecology port requires an explicit native formula or exact debt reason: ${critterId}/${direction}/${port.materialId}`,
    );
  }

  assertPortParity(port, solver, `${critterId}/${direction}/${port.materialId}`);
  const player = projectPlayerFlowValue({
    session,
    key: `${prefix}.player`,
    label: `${materialLabel}${verb}量`,
    materialId: port.materialId,
    unitLabel: args.unitLabel,
    solverCoefficient: solver,
  });
  const explained = createExplainedPort({
    portKey: `ecology/${direction}/${port.materialId}/${index}`,
    direction,
    materialId: port.materialId,
    playerValue: player,
    solverCoefficient: solver,
    display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, args.unitLabel) },
    session,
  });
  return Object.freeze({ metrics: Object.freeze([solver, player]), port: explained });
}

export function buildCritterEcologyEvidence(args: Readonly<{
  session: CalculationSession;
  critterId: string;
  config: CritterConfig;
  unitLabel?: string;
  coveredPorts: readonly ExplainedPort[];
  legacy?: CritterPorts;
  turnover?: CritterTurnoverCalculation;
}>): EcologyBuild {
  const legacy = args.legacy ?? critterPorts(args.critterId, args.config);
  const turnover = args.turnover ?? critterTurnoverCalculation(args.critterId, args.config);
  args.session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  args.session.registerSource({ id: SOURCE_SETTING, label: '当前养殖设置', kind: 'player-setting' });
  args.session.registerSource({ id: SOURCE_RULE, label: '小动物生态规则', kind: 'model-rule' });
  if (!args.session.semantics.units.has('critter/process')) {
    args.session.semantics.units.register({
      id: 'critter/process',
      symbol: '只/单位过程',
      dimension: { entity: 1, instance: -1 },
      scale: 1,
    });
  }

  const covered = new Set(args.coveredPorts.map((port) => `${port.direction}/${port.materialId}`));
  const metrics: CalculatedQuantity[] = [];
  const ports: ExplainedPort[] = [];
  const recipePortBySource = new Map<CritterPort, ExplainedPort>();
  for (const [direction, sourcePorts] of [['input', legacy.inputs], ['output', legacy.outputs]] as const) {
    sourcePorts.forEach((port, index) => {
      if (covered.has(`${direction}/${port.materialId}`)) return;
      const built = buildOnePort({
        session: args.session,
        critterId: args.critterId,
        config: args.config,
        legacy,
        turnover,
        direction,
        port,
        index,
        unitLabel: args.unitLabel,
      });
      metrics.push(...built.metrics);
      ports.push(built.port);
      recipePortBySource.set(port, built.port);
    });
  }
  // `legacy.outputs` intentionally contains only one visible edge for a
  // product shared by several diets. Every diet still needs its own exact
  // recipe coefficient, so build evidence-only ports for the hidden branches.
  let hiddenIndex = legacy.outputs.length;
  for (const food of legacy.meta.foodPorts) {
    for (const port of [food.outPort, ...(food.extraOutputs ?? [])]) {
      if (!port || recipePortBySource.has(port)) continue;
      const built = buildOnePort({
        session: args.session,
        critterId: args.critterId,
        config: args.config,
        legacy,
        turnover,
        direction: 'output',
        port,
        index: hiddenIndex++,
        unitLabel: args.unitLabel,
      });
      metrics.push(...built.metrics);
      recipePortBySource.set(port, built.port);
    }
  }
  return Object.freeze({
    metrics: Object.freeze(metrics),
    ports: Object.freeze(ports),
    recipePortBySource,
  });
}
