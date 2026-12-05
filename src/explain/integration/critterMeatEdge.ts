import type { CritterConfig } from '../../types';
import { critterTurnoverCalculation } from '../../data/critterModel';
import { foods, flowDisplayValue, nameOf } from '../../data/database';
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
  multiply,
  nearest,
  projectCalculationDocument,
  quantity,
  type CalculationDocument,
} from '../core';

export type CritterMeatEdgeEvidence = Readonly<{
  document: CalculationDocument;
  valueLabel: string;
}>;

/**
 * Builds a formula trace from the same lifecycle inputs used by critterPorts.
 * Returning null means the selected output is not a caloric death drop or the
 * reconstructed formula does not exactly agree with the live edge.
 */
export function buildCritterMeatEdgeEvidence(
  critterId: string,
  config: CritterConfig,
  materialId: string,
  edgeRateGs: number,
): CritterMeatEdgeEvidence | null {
  const turnoverRecord = critterTurnoverCalculation(critterId, config);
  const drop = turnoverRecord.drops.find((item) => item.outputMaterialId === materialId && !item.asLive);
  const calorieDensity = foods.find((item) => item.id === materialId)?.calories;
  if (!drop || !(calorieDensity > 0) || config.deathProduct === 'live') return null;

  const lifecycle = turnoverRecord.lifecycle;
  if (!(lifecycle.lifeCycles > 0)) return null;

  const semantics = new SemanticRegistry();
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-lifecycle', label: '当前生命周期模型', kind: 'model-processing' });
  semantics.registerSource({ id: 'source.population-rule', label: '稳定种群规则', kind: 'model-rule' });
  semantics.registerMetric({ id: 'critter.adult-occupancy', label: '成体占栏周期', unitId: 'cycle', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.baby-occupancy', label: '幼体占栏周期', unitId: 'cycle', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.total-occupancy', label: '实际占栏周期', unitId: 'cycle', kind: 'derived' });
  semantics.registerMetric({ id: 'critter.turnover', label: '死亡周转率', unitId: '1/cycle/critter', kind: 'derived' });
  semantics.registerMetric({ id: 'critter.drop-mass', label: `每次死亡${nameOf(materialId)}掉落量`, unitId: 'kg', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.drop-output', label: `${nameOf(materialId)}质量产出`, unitId: 'kg/cycle/critter', kind: 'derived' });
  semantics.registerMetric({ id: 'food.calorie-density', label: `${nameOf(materialId)}热量密度`, unitId: 'kcal/kg', kind: 'fact' });
  semantics.registerMetric({ id: 'edge.output', label: `${nameOf(materialId)}产出量`, unitId: 'kcal/cycle/critter', kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.critter.total-occupancy',
    metricId: 'critter.total-occupancy',
    expression: add(input('critter.adult-occupancy'), input('critter.baby-occupancy')),
    ruleSourceId: 'source.population-rule',
  });
  formulas.register({
    id: 'formula.critter.turnover',
    metricId: 'critter.turnover',
    expression: divide(constant(quantity(1, semantics.units.get('per-critter'))), input('critter.total-occupancy')),
    ruleSourceId: 'source.population-rule',
  });
  formulas.register({
    id: 'formula.critter.drop-output',
    metricId: 'critter.drop-output',
    expression: multiply(input('critter.turnover'), input('critter.drop-mass')),
    ruleSourceId: 'source.population-rule',
  });
  formulas.register({
    id: 'formula.edge.output',
    metricId: 'edge.output',
    expression: multiply(input('critter.drop-output'), input('food.calorie-density')),
    ruleSourceId: 'source.population-rule',
    displayRounding: nearest(0, '边标签显示为整数'),
  });

  const occupancy = engine.evaluateFormula('formula.critter.total-occupancy', {
    values: {
      'critter.adult-occupancy': fact(
        'critter.adult-occupancy',
        quantity(lifecycle.adultLifeCycles, semantics.units.get('cycle')),
        'source.current-lifecycle',
      ),
      'critter.baby-occupancy': fact(
        'critter.baby-occupancy',
        quantity(lifecycle.babyResidenceCycles, semantics.units.get('cycle')),
        'source.current-lifecycle',
      ),
    },
  });
  const turnover = engine.evaluateFormula('formula.critter.turnover', {
    values: { 'critter.total-occupancy': derived(occupancy) },
  });
  const mass = engine.evaluateFormula('formula.critter.drop-output', {
    values: {
      'critter.turnover': derived(turnover),
      'critter.drop-mass': fact(
        'critter.drop-mass',
        quantity(drop.dropKgPerDeath, semantics.units.get('kg')),
        'source.game-data',
      ),
    },
  });
  const energy = engine.evaluateFormula('formula.edge.output', {
    values: {
      'critter.drop-output': derived(mass),
      'food.calorie-density': fact(
        'food.calorie-density',
        quantity(calorieDensity, semantics.units.get('kcal/kg')),
        'source.game-data',
      ),
    },
  });

  const edgeDisplayValue = flowDisplayValue(materialId, edgeRateGs);
  if (energy.displayResult.kind !== 'quantity' || Math.abs(energy.displayResult.value - edgeDisplayValue) > 1e-7) return null;
  const expectedMassKgPerCycle = edgeRateGs * 0.6;
  if (mass.result.kind !== 'quantity' || Math.abs(mass.result.value - expectedMassKgPerCycle) > 1e-7) return null;

  return Object.freeze({
    document: projectCalculationDocument(energy, engine),
    valueLabel: `${edgeDisplayValue} kcal/周期·只`,
  });
}
