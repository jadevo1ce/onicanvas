import type { CritterConfig } from '../../types';
import type { Process } from '../../data/processes';
import {
  critterFoodCalculations,
  critters,
  flowLabel,
  flowUnitOf,
  nameOf,
} from '../../data/database';
import { critterPorts } from '../../data/critterModel';
import {
  add,
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  constant,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  projectCalculationDocument,
  quantity,
  round,
  type CalculationDocument,
} from '../core';

export type CritterFoodEdgeEvidence = Readonly<{
  document: CalculationDocument;
  valueLabel: string;
}>;

/**
 * Native formula evidence for a single-food critter digestion output.
 * The same structured food record and critter port metadata drive both the
 * canvas edge and this trace, including the model's two intermediate rounds.
 */
export function buildCritterFoodEdgeEvidence(
  process: Process,
  config: CritterConfig,
  materialId: string,
  edgeRateGs: number,
): CritterFoodEdgeEvidence | null {
  if (process.kind !== 'critter' || !config.fed || flowUnitOf(materialId) !== 'kg') return null;
  const critter = critters.find((candidate) => candidate.id === process.entityId);
  if (!critter) return null;
  const ports = critterPorts(process.entityId, config);
  if (ports.meta.multiFood) return null;
  const foodId = process.inputs.find((port) => port.materialId !== 'Heat')?.materialId
    ?? ports.meta.foodPorts[0]?.foodId;
  const calculation = critterFoodCalculations(critter).find((row) => (
    row.food === foodId && row.product === materialId
  ));
  if (!calculation) return null;

  const currentOutput = calculation.produceKg * ports.meta.feedMul;
  if (Math.abs(currentOutput - edgeRateGs * 0.6) > 1e-7) return null;

  const semantics = new SemanticRegistry();
  semantics.units.register({ id: 'kg/kg', symbol: 'kg/kg', dimension: {}, scale: 1 });
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.digestion-rule', label: '消化与年龄结构规则', kind: 'model-rule' });

  const foodName = nameOf(calculation.food);
  const productName = nameOf(materialId);
  semantics.registerMetric({ id: 'food.base-calories', label: '每周期基础卡路里消耗', unitId: 'kcal/cycle/critter', kind: 'fact' });
  semantics.registerMetric({ id: 'food.energy-density', label: `${foodName}热量密度`, unitId: 'kcal/kg', kind: 'fact' });
  semantics.registerMetric({ id: 'food.base-intake', label: `${foodName}基础进食量`, unitId: 'kg/cycle/critter', kind: 'derived' });
  semantics.registerMetric({ id: 'food.conversion-rate', label: `${productName}食谱转化率`, unitId: 'kg/kg', kind: 'fact' });
  semantics.registerMetric({ id: 'food.base-output', label: `${productName}基础产量`, unitId: 'kg/cycle/critter', kind: 'derived' });
  semantics.registerMetric({ id: 'critter.metabolism', label: '状态代谢倍率', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'critter.adult-fraction', label: '成年占总数', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'critter.baby-fraction', label: '幼崽占总数', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'critter.effective-metabolism', label: '有效代谢倍率', unitId: 'scalar', kind: 'derived' });
  semantics.registerMetric({ id: 'edge.output', label: `${productName}产出量`, unitId: 'kg/cycle/critter', kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.food.base-intake',
    metricId: 'food.base-intake',
    expression: round(
      divide(input('food.base-calories'), input('food.energy-density')),
      nearest(2, '模型中间量保留两位小数'),
    ),
    ruleSourceId: 'source.digestion-rule',
  });
  formulas.register({
    id: 'formula.food.base-output',
    metricId: 'food.base-output',
    expression: round(
      multiply(input('food.base-intake'), input('food.conversion-rate')),
      nearest(2, '模型中间量保留两位小数'),
    ),
    ruleSourceId: 'source.digestion-rule',
  });
  formulas.register({
    id: 'formula.critter.effective-metabolism',
    metricId: 'critter.effective-metabolism',
    expression: multiply(
      input('critter.metabolism'),
      add(
        input('critter.adult-fraction'),
        multiply(
          constant(quantity(0.1, semantics.units.get('scalar'))),
          input('critter.baby-fraction'),
        ),
      ),
    ),
    ruleSourceId: 'source.digestion-rule',
  });
  formulas.register({
    id: 'formula.edge.output',
    metricId: 'edge.output',
    expression: multiply(input('food.base-output'), input('critter.effective-metabolism')),
    ruleSourceId: 'source.digestion-rule',
  });

  const baseIntake = engine.evaluateFormula('formula.food.base-intake', {
    values: {
      'food.base-calories': fact(
        'food.base-calories',
        quantity(calculation.baseCaloriesPerCycleKcal, semantics.units.get('kcal/cycle/critter')),
        'source.game-data',
      ),
      'food.energy-density': fact(
        'food.energy-density',
        quantity(calculation.foodCaloriesPerKgKcal, semantics.units.get('kcal/kg')),
        'source.game-data',
      ),
    },
  });
  const baseOutput = engine.evaluateFormula('formula.food.base-output', {
    values: {
      'food.base-intake': derived(baseIntake),
      'food.conversion-rate': fact(
        'food.conversion-rate',
        quantity(calculation.conversionRate, semantics.units.get('kg/kg')),
        'source.game-data',
      ),
    },
  });
  const effectiveMetabolism = engine.evaluateFormula('formula.critter.effective-metabolism', {
    values: {
      'critter.metabolism': fact(
        'critter.metabolism',
        quantity(ports.meta.metabolismMul, semantics.units.get('scalar')),
        'source.current-setting',
      ),
      'critter.baby-fraction': fact(
        'critter.baby-fraction',
        quantity(ports.meta.babyFrac, semantics.units.get('scalar')),
        'source.current-setting',
      ),
      'critter.adult-fraction': fact(
        'critter.adult-fraction',
        quantity(ports.meta.popAdultsPerCount, semantics.units.get('scalar')),
        'source.current-setting',
      ),
    },
  });
  const output = engine.evaluateFormula('formula.edge.output', {
    values: {
      'food.base-output': derived(baseOutput),
      'critter.effective-metabolism': derived(effectiveMetabolism),
    },
  });

  return Object.freeze({
    document: projectCalculationDocument(output, engine),
    valueLabel: flowLabel(materialId, edgeRateGs, '·只'),
  });
}
