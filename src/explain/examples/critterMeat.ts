import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  calculationDocumentToMarkdown,
  condition,
  conditional,
  constant,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  projectCalculationDocument,
  quantity,
  subtract,
  type CalculationDocument,
  type CalculationTrace,
} from '../core';

export type CritterMeatExampleSettings = Readonly<{
  replenishment: 'adult' | 'hatchling';
  lifespanCycles?: number;
  juvenileCycles?: number;
  meatDropKg?: number;
  meatCaloriesPerKg?: number;
}>;

export type CritterMeatExample = Readonly<{
  engine: ExplainEngine;
  trace: CalculationTrace;
  document: CalculationDocument;
  markdown: string;
}>;

export function createCritterMeatExample(settings: CritterMeatExampleSettings): CritterMeatExample {
  const semantics = new SemanticRegistry();
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.population-model', label: '稳定种群模型', kind: 'model-rule' });
  semantics.registerCondition({ id: 'condition.replenishment-adult', label: '补充方式为成年' });

  semantics.registerMetric({ id: 'critter.lifespan', label: '完整寿命', unitId: 'cycle', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.juvenile-duration', label: '幼体成长阶段', unitId: 'cycle', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.effective-occupancy', label: '有效占栏周期', unitId: 'cycle', kind: 'derived' });
  semantics.registerMetric({ id: 'critter.turnover-frequency', label: '每只每周期换代频率', unitId: '1/cycle/critter', kind: 'derived' });
  semantics.registerMetric({ id: 'critter.meat-drop', label: '每次老死掉落量', unitId: 'kg', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.meat-mass', label: '肉的质量产出', unitId: 'kg/cycle/critter', kind: 'derived' });
  semantics.registerMetric({ id: 'food.meat-calorie-density', label: '肉热量密度', unitId: 'kcal/kg', kind: 'fact' });
  semantics.registerMetric({ id: 'critter.meat-energy', label: '肉产出量', unitId: 'kcal/cycle/critter', kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  const perCritter = semantics.units.get('per-critter');

  formulas.register({
    id: 'formula.critter.effective-occupancy',
    metricId: 'critter.effective-occupancy',
    expression: conditional(
      'condition.replenishment-adult',
      subtract(input('critter.lifespan'), input('critter.juvenile-duration')),
      input('critter.lifespan'),
    ),
    ruleSourceId: 'source.population-model',
  });
  formulas.register({
    id: 'formula.critter.turnover-frequency',
    metricId: 'critter.turnover-frequency',
    expression: divide(constant(quantity(1, perCritter)), input('critter.effective-occupancy')),
    ruleSourceId: 'source.population-model',
  });
  formulas.register({
    id: 'formula.critter.meat-mass',
    metricId: 'critter.meat-mass',
    expression: multiply(input('critter.turnover-frequency'), input('critter.meat-drop')),
    ruleSourceId: 'source.population-model',
  });
  formulas.register({
    id: 'formula.critter.meat-energy',
    metricId: 'critter.meat-energy',
    expression: multiply(input('critter.meat-mass'), input('food.meat-calorie-density')),
    ruleSourceId: 'source.population-model',
    displayRounding: nearest(0, '边标签显示为整数'),
  });

  const gameData = 'source.game-data';
  const occupancy = engine.evaluateFormula('formula.critter.effective-occupancy', {
    values: {
      'critter.lifespan': fact('critter.lifespan', quantity(settings.lifespanCycles ?? 200, semantics.units.get('cycle')), gameData),
      'critter.juvenile-duration': fact('critter.juvenile-duration', quantity(settings.juvenileCycles ?? 5, semantics.units.get('cycle')), gameData),
    },
    conditions: {
      'condition.replenishment-adult': condition(
        'condition.replenishment-adult',
        settings.replenishment === 'adult',
        'source.current-setting',
      ),
    },
  });
  const turnover = engine.evaluateFormula('formula.critter.turnover-frequency', {
    values: { 'critter.effective-occupancy': derived(occupancy) },
  });
  const mass = engine.evaluateFormula('formula.critter.meat-mass', {
    values: {
      'critter.turnover-frequency': derived(turnover),
      'critter.meat-drop': fact(
        'critter.meat-drop',
        quantity(settings.meatDropKg ?? 14, semantics.units.get('kg')),
        gameData,
      ),
    },
  });
  const energy = engine.evaluateFormula('formula.critter.meat-energy', {
    values: {
      'critter.meat-mass': derived(mass),
      'food.meat-calorie-density': fact(
        'food.meat-calorie-density',
        quantity(settings.meatCaloriesPerKg ?? 1600, semantics.units.get('kcal/kg')),
        gameData,
      ),
    },
  });
  const document = projectCalculationDocument(energy, engine);
  return Object.freeze({ engine, trace: energy, document, markdown: calculationDocumentToMarkdown(document) });
}
