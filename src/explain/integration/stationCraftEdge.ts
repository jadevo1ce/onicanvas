import type { ProcessNodeData } from '../../types';
import type { Process } from '../../data/processes';
import { flowLabel, nameOf } from '../../data/database';
import {
  FARM_STATION_BASE_CRAFT_SECONDS,
  FARM_STATION_ENTITY_ID,
  FARM_STATION_LIGHT_BONUS,
  FARM_STATION_MACHINERY_BONUS_PER_POINT,
  farmStationStats,
} from '../../data/farmStationModel';
import {
  LIT_WORK_SPEED_BONUS,
  MACHINERY_WORK_SPEED_PER_POINT,
  POWER_CONTROL_STATION_BASE_CRAFT_SECONDS,
  POWER_CONTROL_STATION_ENTITY_ID,
  powerControlStationStats,
} from '../../data/generatorTuneModel';
import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  add,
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

export type StationCraftEdgeEvidence = Readonly<{
  document: CalculationDocument;
  valueLabel: string;
}>;

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-8 * scale;
}

/** Native craft-speed evidence for the farm station and power control station. */
export function buildStationCraftEdgeEvidence(
  process: Process,
  processData: ProcessNodeData,
  materialId: string,
  direction: 'input' | 'output',
  edgeRateGs: number,
): StationCraftEdgeEvidence | null {
  const farm = process.entityId === FARM_STATION_ENTITY_ID;
  const power = process.entityId === POWER_CONTROL_STATION_ENTITY_ID;
  if (!farm && !power) return null;
  const station = farm
    ? (() => {
      const stats = farmStationStats(processData.farmStation ?? {});
      return {
        makerMachinery: stats.makerMachinery,
        makerLit: stats.makerLit,
        inputRateGs: stats.inputRateGs,
        outputRateGs: stats.outputRateGs,
        craftsPerCycle: stats.itemsPerCycle,
      };
    })()
    : (() => {
      const stats = powerControlStationStats(processData.powerControlStation ?? {});
      return {
        makerMachinery: stats.makerMachinery,
        makerLit: stats.makerLit,
        inputRateGs: stats.inputRateGs,
        outputRateGs: stats.outputRateGs,
        craftsPerCycle: stats.chipsPerCycle,
      };
    })();
  const expectedRate = direction === 'input' ? station.inputRateGs : station.outputRateGs;
  if (!near(expectedRate, edgeRateGs)) return null;
  const display = edgeDisplaySpec(materialId);
  if (!display) return null;

  const baseSeconds = farm ? FARM_STATION_BASE_CRAFT_SECONDS : POWER_CONTROL_STATION_BASE_CRAFT_SECONDS;
  const machineryPerPoint = farm ? FARM_STATION_MACHINERY_BONUS_PER_POINT : MACHINERY_WORK_SPEED_PER_POINT;
  const machinery = station.makerMachinery;
  const lit = station.makerLit;
  const lightBonus = farm ? FARM_STATION_LIGHT_BONUS : LIT_WORK_SPEED_BONUS;
  const itemsPerCycle = station.craftsPerCycle;
  const amountPerCraft = display.exactValue(edgeRateGs) / itemsPerCycle;

  const semantics = new SemanticRegistry();
  registerEdgeDisplayUnit(semantics, display);
  semantics.units.register({ id: 'crafts/cycle/building', symbol: '次/周期·台', dimension: {}, scale: 1 });
  semantics.units.register({ id: 'edge/amount-per-craft', symbol: `${display.symbol.replace('/周期·台', '')}/次`, dimension: display.dimension, scale: 1 });
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.work-rule', label: '工作速度规则', kind: 'model-rule' });

  semantics.registerMetric({ id: 'work.base-speed', label: '基础工作速度', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.machinery', label: '机械属性', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'work.bonus-per-point', label: '每点机械属性加成', unitId: 'scalar', kind: 'fact' });
  semantics.registerMetric({ id: 'work.light-bonus', label: '明亮工作区加成', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'work.speed', label: '实际工作速度', unitId: 'scalar', kind: 'derived' });
  semantics.registerMetric({ id: 'work.base-seconds', label: '基础制作时间', unitId: 'second', kind: 'fact' });
  semantics.registerMetric({ id: 'work.craft-seconds', label: '每次制作时间', unitId: 'second', kind: 'derived' });
  semantics.registerMetric({ id: 'work.cycle-seconds', label: '每周期可用时间', unitId: 'second', kind: 'fact' });
  semantics.registerMetric({ id: 'work.crafts-per-cycle', label: '每周期制作次数', unitId: 'crafts/cycle/building', kind: 'derived' });
  semantics.registerMetric({ id: 'edge.amount-per-craft', label: `每次制作的${nameOf(materialId)}数量`, unitId: 'edge/amount-per-craft', kind: 'fact' });
  semantics.registerMetric({ id: 'edge.output', label: `${nameOf(materialId)}${direction === 'input' ? '输入' : '产出'}量`, unitId: display.unitId, kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.work.speed',
    metricId: 'work.speed',
    expression: add(
      input('work.base-speed'),
      multiply(input('work.machinery'), input('work.bonus-per-point')),
      input('work.light-bonus'),
    ),
    ruleSourceId: 'source.work-rule',
  });
  formulas.register({
    id: 'formula.work.craft-seconds',
    metricId: 'work.craft-seconds',
    expression: divide(input('work.base-seconds'), input('work.speed')),
    ruleSourceId: 'source.work-rule',
  });
  formulas.register({
    id: 'formula.work.crafts-per-cycle',
    metricId: 'work.crafts-per-cycle',
    expression: divide(input('work.cycle-seconds'), input('work.craft-seconds')),
    ruleSourceId: 'source.work-rule',
  });
  formulas.register({
    id: 'formula.edge.output',
    metricId: 'edge.output',
    expression: multiply(input('edge.amount-per-craft'), input('work.crafts-per-cycle')),
    outputUnitId: display.unitId,
    ruleSourceId: 'source.work-rule',
    displayRounding: display.displayRounding,
  });

  const speed = engine.evaluateFormula('formula.work.speed', {
    values: {
      'work.base-speed': fact('work.base-speed', quantity(1, semantics.units.get('scalar')), 'source.work-rule'),
      'work.machinery': fact('work.machinery', quantity(machinery, semantics.units.get('scalar')), 'source.current-setting'),
      'work.bonus-per-point': fact('work.bonus-per-point', quantity(machineryPerPoint, semantics.units.get('scalar')), 'source.game-data'),
      'work.light-bonus': fact('work.light-bonus', quantity(lit ? lightBonus : 0, semantics.units.get('scalar')), 'source.current-setting'),
    },
  });
  const craftSeconds = engine.evaluateFormula('formula.work.craft-seconds', {
    values: {
      'work.base-seconds': fact('work.base-seconds', quantity(baseSeconds, semantics.units.get('second')), 'source.game-data'),
      'work.speed': derived(speed),
    },
  });
  const crafts = engine.evaluateFormula('formula.work.crafts-per-cycle', {
    values: {
      'work.cycle-seconds': fact('work.cycle-seconds', quantity(600, semantics.units.get('second')), 'source.game-data'),
      'work.craft-seconds': derived(craftSeconds),
    },
  });
  const output = engine.evaluateFormula('formula.edge.output', {
    values: {
      'edge.amount-per-craft': fact(
        'edge.amount-per-craft',
        quantity(amountPerCraft, semantics.units.get('edge/amount-per-craft')),
        'source.game-data',
      ),
      'work.crafts-per-cycle': derived(crafts),
    },
  });
  if (output.result.kind !== 'quantity' || !near(output.result.value, display.exactValue(edgeRateGs))) return null;
  return Object.freeze({
    document: projectCalculationDocument(output, engine),
    valueLabel: flowLabel(materialId, edgeRateGs, '·台'),
  });
}
