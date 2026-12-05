import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  calculationDocumentToMarkdown,
  fact,
  input,
  multiply,
  projectCalculationDocument,
  quantity,
  type CalculationBinding,
  type CalculationDocument,
  type CalculationTrace,
  type TraceCoverage,
} from '../core';

export type LinearProcessExampleSettings = Readonly<{
  unitOutput?: number;
  scale?: number;
  omitScale?: boolean;
  coverage?: TraceCoverage;
}>;

export type LinearProcessExample = Readonly<{
  engine: ExplainEngine;
  trace: CalculationTrace;
  document: CalculationDocument;
  markdown: string;
}>;

/** A minimal ordinary process: the same executable expression powers result, edge label and explanation. */
export function createLinearProcessExample(settings: LinearProcessExampleSettings = {}): LinearProcessExample {
  const semantics = new SemanticRegistry();
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-graph', label: '当前计算图', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.linear-process', label: '线性过程规则', kind: 'model-rule' });
  semantics.registerMetric({ id: 'process.unit-output', label: '每台氧气产出量', unitId: 'kg/cycle/building', kind: 'fact' });
  semantics.registerMetric({ id: 'process.scale', label: '运行规模', unitId: 'building', kind: 'setting' });
  semantics.registerMetric({ id: 'process.total-output', label: '氧气产出量', unitId: 'kg/cycle', kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.process.total-output',
    metricId: 'process.total-output',
    expression: multiply(input('process.unit-output'), input('process.scale')),
    ruleSourceId: 'source.linear-process',
  });

  const values: Record<string, CalculationBinding> = {
    'process.unit-output': fact(
      'process.unit-output',
      quantity(settings.unitOutput ?? 888, semantics.units.get('kg/cycle/building')),
      'source.game-data',
    ),
  };
  if (!settings.omitScale) {
    values['process.scale'] = fact(
      'process.scale',
      quantity(settings.scale ?? 1000 / 888, semantics.units.get('building')),
      'source.current-graph',
    );
  }
  const trace = engine.evaluateFormula('formula.process.total-output', {
    values,
    ...(settings.coverage ? { coverage: settings.coverage } : {}),
  });
  const document = projectCalculationDocument(trace, engine);
  return Object.freeze({ engine, trace, document, markdown: calculationDocumentToMarkdown(document) });
}
