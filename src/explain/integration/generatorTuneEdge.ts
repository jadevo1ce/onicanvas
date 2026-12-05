import type { ProcessNodeData } from '../../types';
import type { Process } from '../../data/processes';
import { flowLabel, nameOf } from '../../data/database';
import {
  GENERATOR_TUNE_BASE_DURATION_CYCLES,
  GENERATOR_TUNE_BASE_INSTALL_SECONDS,
  GENERATOR_TUNE_DURATION_PER_MACHINERY,
  LIT_WORK_SPEED_BONUS,
  MACHINERY_WORK_SPEED_PER_POINT,
  POWER_STATION_TOOLS_MATERIAL_ID,
  SECONDS_PER_CYCLE,
  generatorTuneStats,
} from '../../data/generatorTuneModel';
import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  add,
  asUnit,
  derived,
  divide,
  fact,
  input,
  multiply,
  projectCalculationDocument,
  quantity,
  type CalculationDocument,
} from '../core';
import { edgeDisplaySpec, registerEdgeDisplayUnit } from './edgeDisplayUnit';

export type GeneratorTuneEdgeEvidence = Readonly<{
  document: CalculationDocument;
  valueLabel: string;
}>;

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-8 * scale;
}

/** Native maintenance formula for the microchip edge attached to a tuned generator. */
export function buildGeneratorTuneEdgeEvidence(
  process: Process,
  processData: ProcessNodeData,
  materialId: string,
  direction: 'input' | 'output',
  edgeRateGs: number,
): GeneratorTuneEdgeEvidence | null {
  if (direction !== 'input' || materialId !== POWER_STATION_TOOLS_MATERIAL_ID) return null;
  const stats = generatorTuneStats(processData.generatorTune ?? {});
  if (!stats.enabled || !near(stats.chipRateGs, edgeRateGs)) return null;
  const display = edgeDisplaySpec(materialId);
  if (!display) return null;

  const semantics = new SemanticRegistry();
  registerEdgeDisplayUnit(semantics, display);
  semantics.units.register({ id: 'cycles-per-machinery', symbol: '周期/点', dimension: { time: 1 }, scale: 1 });
  semantics.units.register({ id: 'maintenance-events', symbol: '次/周期·台', dimension: {}, scale: 1 });
  semantics.units.register({ id: 'chip-per-event', symbol: '枚/次', dimension: display.dimension, scale: 1 });
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.tune-rule', label: '工程师调整维护规则', kind: 'model-rule' });

  semantics.registerMetric({ id: 'tune.machinery', label: '机械属性', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'tune.base-duration', label: '基础调校持续时间', unitId: 'cycle', kind: 'fact' });
  semantics.registerMetric({ id: 'tune.duration-per-point', label: '每点机械属性延长时间', unitId: 'cycles-per-machinery', kind: 'fact' });
  semantics.registerMetric({ id: 'tune.duration', label: '调校效果持续时间', unitId: 'cycle', kind: 'derived' });
  semantics.registerMetric({ id: 'work.base-speed', label: '基础安装速度', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.bonus-per-point', label: '每点机械属性速度加成', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.light-bonus', label: '明亮工作区加成', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'work.speed', label: '实际安装速度', unitId: 'scalar', kind: 'derived' });
  semantics.registerMetric({ id: 'work.base-install-seconds', label: '基础安装工时', unitId: 'second', kind: 'fact' });
  semantics.registerMetric({ id: 'work.install-seconds', label: '重新安装净工时', unitId: 'second', kind: 'derived' });
  semantics.registerMetric({ id: 'tune.interval', label: '两次芯片安装的间隔', unitId: 'second', kind: 'derived' });
  semantics.registerMetric({ id: 'tune.cycle-seconds', label: '每周期秒数', unitId: 'second', kind: 'fact' });
  semantics.registerMetric({ id: 'tune.events', label: '每周期芯片安装次数', unitId: 'maintenance-events', kind: 'derived' });
  semantics.registerMetric({ id: 'tune.chip-per-event', label: '每次安装消耗芯片', unitId: 'chip-per-event', kind: 'fact' });
  semantics.registerMetric({ id: 'edge.output', label: `${nameOf(materialId)}输入量`, unitId: display.unitId, kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.tune.duration',
    metricId: 'tune.duration',
    expression: add(
      input('tune.base-duration'),
      multiply(input('tune.duration-per-point'), input('tune.machinery')),
    ),
    ruleSourceId: 'source.tune-rule',
  });
  formulas.register({
    id: 'formula.work.speed',
    metricId: 'work.speed',
    expression: add(
      input('work.base-speed'),
      multiply(input('work.bonus-per-point'), input('tune.machinery')),
      input('work.light-bonus'),
    ),
    ruleSourceId: 'source.tune-rule',
  });
  formulas.register({
    id: 'formula.work.install-seconds',
    metricId: 'work.install-seconds',
    expression: divide(input('work.base-install-seconds'), input('work.speed')),
    ruleSourceId: 'source.tune-rule',
  });
  formulas.register({
    id: 'formula.tune.interval',
    metricId: 'tune.interval',
    expression: add(asUnit(input('tune.duration'), 'second'), input('work.install-seconds')),
    ruleSourceId: 'source.tune-rule',
  });
  formulas.register({
    id: 'formula.tune.events',
    metricId: 'tune.events',
    expression: divide(input('tune.cycle-seconds'), input('tune.interval')),
    ruleSourceId: 'source.tune-rule',
  });
  formulas.register({
    id: 'formula.edge.output',
    metricId: 'edge.output',
    expression: multiply(input('tune.events'), input('tune.chip-per-event')),
    outputUnitId: display.unitId,
    ruleSourceId: 'source.tune-rule',
    displayRounding: display.displayRounding,
  });

  const duration = engine.evaluateFormula('formula.tune.duration', {
    values: {
      'tune.base-duration': fact('tune.base-duration', quantity(GENERATOR_TUNE_BASE_DURATION_CYCLES, semantics.units.get('cycle')), 'source.game-data'),
      'tune.duration-per-point': fact('tune.duration-per-point', quantity(GENERATOR_TUNE_DURATION_PER_MACHINERY, semantics.units.get('cycles-per-machinery')), 'source.game-data'),
      'tune.machinery': fact('tune.machinery', quantity(stats.tunerMachinery, semantics.units.get('scalar')), 'source.current-setting'),
    },
  });
  const speed = engine.evaluateFormula('formula.work.speed', {
    values: {
      'work.base-speed': fact('work.base-speed', quantity(1, semantics.units.get('scalar')), 'source.tune-rule'),
      'work.bonus-per-point': fact('work.bonus-per-point', quantity(MACHINERY_WORK_SPEED_PER_POINT, semantics.units.get('scalar')), 'source.game-data'),
      'tune.machinery': fact('tune.machinery', quantity(stats.tunerMachinery, semantics.units.get('scalar')), 'source.current-setting'),
      'work.light-bonus': fact('work.light-bonus', quantity(stats.installerLit ? LIT_WORK_SPEED_BONUS : 0, semantics.units.get('scalar')), 'source.current-setting'),
    },
  });
  const install = engine.evaluateFormula('formula.work.install-seconds', {
    values: {
      'work.base-install-seconds': fact('work.base-install-seconds', quantity(GENERATOR_TUNE_BASE_INSTALL_SECONDS, semantics.units.get('second')), 'source.game-data'),
      'work.speed': derived(speed),
    },
  });
  const interval = engine.evaluateFormula('formula.tune.interval', {
    values: {
      'tune.duration': derived(duration),
      'work.install-seconds': derived(install),
    },
  });
  const events = engine.evaluateFormula('formula.tune.events', {
    values: {
      'tune.cycle-seconds': fact('tune.cycle-seconds', quantity(SECONDS_PER_CYCLE, semantics.units.get('second')), 'source.game-data'),
      'tune.interval': derived(interval),
    },
  });
  const output = engine.evaluateFormula('formula.edge.output', {
    values: {
      'tune.events': derived(events),
      'tune.chip-per-event': fact('tune.chip-per-event', quantity(1, semantics.units.get('chip-per-event')), 'source.game-data'),
    },
  });
  if (output.result.kind !== 'quantity' || !near(output.result.value, display.exactValue(edgeRateGs))) return null;
  return Object.freeze({
    document: projectCalculationDocument(output, engine),
    valueLabel: flowLabel(materialId, edgeRateGs, '·台'),
  });
}
