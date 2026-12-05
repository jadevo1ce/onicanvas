import type { ProcessNodeData } from '../../types';
import type { Process } from '../../data/processes';
import { flowLabel, nameOf } from '../../data/database';
import {
  MANUAL_WORK_MIN_SPEED,
  METAL_REFINERY_DRAIN_SECONDS,
  manualWorkStats,
} from '../../data/manualFabricatorModel';
import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  add,
  constant,
  derived,
  divide,
  fact,
  input,
  maximum,
  multiply,
  projectCalculationDocument,
  quantity,
  type CalculationDocument,
  type CalculationTrace,
  type Expression,
} from '../core';
import { edgeDisplaySpec, registerEdgeDisplayUnit } from './edgeDisplayUnit';

export type ManualWorkEdgeEvidence = Readonly<{
  document: CalculationDocument;
  valueLabel: string;
}>;

type EdgeDirection = 'input' | 'output';

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-8 * scale;
}

/** Native evidence for manual recipe, research, compost and oil-well coefficients. */
export function buildManualWorkEdgeEvidence(
  process: Process,
  processData: ProcessNodeData,
  materialId: string,
  direction: EdgeDirection,
  edgeRateGs: number,
): ManualWorkEdgeEvidence | null {
  const stats = manualWorkStats(process, processData.manualWork ?? {});
  if (!stats.applicable || !stats.profile) return null;
  const port = (direction === 'input' ? process.inputs : process.outputs)
    .find((candidate) => candidate.materialId === materialId);
  if (!port) return null;
  const scale = port.rateBasis === 'active' ? stats.activeDuty : stats.throughputMultiplier;
  if (!near(port.rate * scale, edgeRateGs)) return null;
  const display = edgeDisplaySpec(materialId);
  if (!display) return null;

  const semantics = new SemanticRegistry();
  registerEdgeDisplayUnit(semantics, display);
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.work-rule', label: '人工工作效率规则', kind: 'model-rule' });
  semantics.registerSource({ id: 'source.steady-rule', label: '长期稳态规则', kind: 'model-rule' });

  semantics.registerMetric({ id: 'work.base-speed', label: '基础工作速度', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.attribute-bonus', label: `${stats.profile.attributeLabel}属性加成`, unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'work.light-bonus', label: '明亮工作区加成', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'work.room-bonus', label: '房间工作加成', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'work.minimum-speed', label: '最低工作速度', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.flat-bonus', label: '设施固定效率加成', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.speed', label: '实际工作速度', unitId: 'scalar', kind: 'derived' });
  semantics.registerMetric({ id: 'work.multiplier', label: '长期吞吐倍率', unitId: 'scalar', kind: 'derived' });
  semantics.registerMetric({ id: 'edge.base-rate', label: `${nameOf(materialId)}基础端口值`, unitId: display.unitId, kind: 'fact' });
  semantics.registerMetric({ id: 'edge.output', label: `${nameOf(materialId)}${direction === 'input' ? '输入' : '产出'}量`, unitId: display.unitId, kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.work.speed',
    metricId: 'work.speed',
    expression: add(
      input('work.flat-bonus'),
      maximum(
        input('work.minimum-speed'),
        add(
          input('work.base-speed'),
          input('work.attribute-bonus'),
          input('work.light-bonus'),
          input('work.room-bonus'),
        ),
      ),
    ),
    ruleSourceId: 'source.work-rule',
  });

  const speed = engine.evaluateFormula('formula.work.speed', {
    values: {
      'work.base-speed': fact('work.base-speed', quantity(1, semantics.units.get('scalar')), 'source.work-rule'),
      'work.attribute-bonus': fact('work.attribute-bonus', quantity(stats.attributeBonus, semantics.units.get('scalar')), 'source.current-setting'),
      'work.light-bonus': fact('work.light-bonus', quantity(stats.lightBonus, semantics.units.get('scalar')), 'source.current-setting'),
      'work.room-bonus': fact('work.room-bonus', quantity(stats.laboratoryBonus, semantics.units.get('scalar')), 'source.current-setting'),
      'work.minimum-speed': fact('work.minimum-speed', quantity(MANUAL_WORK_MIN_SPEED, semantics.units.get('scalar')), 'source.work-rule'),
      'work.flat-bonus': fact('work.flat-bonus', quantity(stats.flatEfficiencyBonus, semantics.units.get('scalar')), 'source.game-data'),
    },
  });

  let multiplier: CalculationTrace;
  if (stats.baseSeconds != null && stats.workSeconds != null && stats.batchIntervalSeconds != null) {
    semantics.registerMetric({ id: 'work.base-seconds', label: '基础工作时长', unitId: 'second', kind: 'fact' });
    semantics.registerMetric({ id: 'work.seconds', label: '实际工作时长', unitId: 'second', kind: 'derived' });
    semantics.registerMetric({ id: 'work.interval', label: '两次完成之间的长期间隔', unitId: 'second', kind: 'derived' });
    formulas.register({
      id: 'formula.work.seconds',
      metricId: 'work.seconds',
      expression: divide(input('work.base-seconds'), input('work.speed')),
      ruleSourceId: 'source.work-rule',
    });
    const workSeconds = engine.evaluateFormula('formula.work.seconds', {
      values: {
        'work.base-seconds': fact('work.base-seconds', quantity(stats.baseSeconds, semantics.units.get('second')), 'source.game-data'),
        'work.speed': derived(speed),
      },
    });

    let intervalExpression: Expression = input('work.seconds');
    if (stats.periodicDowntime) {
      semantics.registerMetric({ id: 'work.active-seconds', label: '连续生产阶段', unitId: 'second', kind: 'fact' });
      intervalExpression = add(input('work.active-seconds'), input('work.seconds'));
    } else if (process.entityId === 'MetalRefinery') {
      semantics.registerMetric({ id: 'work.drain-seconds', label: '冷却液排空下限', unitId: 'second', kind: 'fact' });
      intervalExpression = maximum(input('work.seconds'), input('work.drain-seconds'));
    }
    formulas.register({
      id: 'formula.work.interval',
      metricId: 'work.interval',
      expression: intervalExpression,
      ruleSourceId: 'source.steady-rule',
    });
    const intervalValues = {
      'work.seconds': derived(workSeconds),
      ...(stats.periodicDowntime ? {
        'work.active-seconds': fact(
          'work.active-seconds',
          quantity(stats.periodicDowntime.activeSeconds, semantics.units.get('second')),
          'source.game-data',
        ),
      } : {}),
      ...(!stats.periodicDowntime && process.entityId === 'MetalRefinery' ? {
        'work.drain-seconds': fact(
          'work.drain-seconds',
          quantity(METAL_REFINERY_DRAIN_SECONDS, semantics.units.get('second')),
          'source.game-data',
        ),
      } : {}),
    };
    const interval = engine.evaluateFormula('formula.work.interval', { values: intervalValues });

    let numerator: Expression;
    const multiplierValues: Record<string, ReturnType<typeof fact> | ReturnType<typeof derived>> = {
      'work.interval': derived(interval),
    };
    if (port.rateBasis === 'active') {
      if (stats.periodicDowntime) {
        numerator = input('work.active-seconds');
        multiplierValues['work.active-seconds'] = fact(
          'work.active-seconds',
          quantity(stats.periodicDowntime.activeSeconds, semantics.units.get('second')),
          'source.game-data',
        );
      } else {
        numerator = input('work.seconds');
        multiplierValues['work.seconds'] = derived(workSeconds);
      }
    } else if (stats.periodicDowntime) {
      const nominal = stats.periodicDowntime.nominalActiveSeconds;
      const metric = nominal == null ? 'work.active-seconds' : 'work.nominal-active-seconds';
      if (nominal != null) semantics.registerMetric({ id: metric, label: '自动生产基础时长', unitId: 'second', kind: 'fact' });
      numerator = input(metric);
      multiplierValues[metric] = fact(metric,
        quantity(nominal ?? stats.periodicDowntime.activeSeconds, semantics.units.get('second')),
        'source.game-data');
    } else {
      numerator = input('work.base-seconds');
      multiplierValues['work.base-seconds'] = fact(
        'work.base-seconds',
        quantity(stats.baseSeconds, semantics.units.get('second')),
        'source.game-data',
      );
    }
    formulas.register({
      id: 'formula.work.multiplier',
      metricId: 'work.multiplier',
      expression: divide(numerator, input('work.interval')),
      ruleSourceId: 'source.steady-rule',
    });
    multiplier = engine.evaluateFormula('formula.work.multiplier', { values: multiplierValues });
  } else {
    formulas.register({
      id: 'formula.work.multiplier',
      metricId: 'work.multiplier',
      expression: port.rateBasis === 'active'
        ? constant(quantity(1, semantics.units.get('scalar')))
        : input('work.speed'),
      ruleSourceId: 'source.steady-rule',
    });
    multiplier = engine.evaluateFormula('formula.work.multiplier', {
      values: port.rateBasis === 'active' ? {} : { 'work.speed': derived(speed) },
    });
  }

  formulas.register({
    id: 'formula.edge.output',
    metricId: 'edge.output',
    expression: multiply(input('edge.base-rate'), input('work.multiplier')),
    ruleSourceId: 'source.steady-rule',
    displayRounding: display.displayRounding,
  });
  const output = engine.evaluateFormula('formula.edge.output', {
    values: {
      'edge.base-rate': fact(
        'edge.base-rate',
        quantity(display.exactValue(port.rate), semantics.units.get(display.unitId)),
        'source.game-data',
      ),
      'work.multiplier': derived(multiplier),
    },
  });

  if (output.result.kind !== 'quantity' || !near(output.result.value, display.exactValue(edgeRateGs))) return null;
  return Object.freeze({
    document: projectCalculationDocument(output, engine),
    valueLabel: flowLabel(materialId, edgeRateGs, '·台'),
  });
}
