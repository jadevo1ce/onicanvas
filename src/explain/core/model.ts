import type { SourceRational } from './rational';

export type DimensionAxis = 'mass' | 'energy' | 'time' | 'entity' | 'building' | 'instance' | 'event' | 'temperature' | 'power' | 'heat' | 'growth' | 'distance';

export type DimensionVector = Readonly<Partial<Record<DimensionAxis, number>>>;

export type UnitDefinition = Readonly<{
  id: string;
  symbol: string;
  dimension: DimensionVector;
  /** Multiplier from this unit to the canonical unit for its dimension. */
  scale: number;
  /**
   * Declared unit ratio for source-formula verification; numeric evaluation and
   * display stay unchanged. Undefined means no declaration; null means an exact
   * derivation failed and must not fall back to its rounded numeric scale.
   */
  exactScale?: SourceRational | null;
}>;

export type Quantity = Readonly<{
  kind: 'quantity';
  value: number;
  unit: UnitDefinition;
}>;

export type UnknownValue = Readonly<{
  kind: 'unknown';
  unitId: string;
  reason: string;
}>;

export type CalculationValue = Quantity | UnknownValue;

export type MetricKind = 'fact' | 'setting' | 'derived' | 'constraint' | 'result';

export type MetricDefinition = Readonly<{
  id: string;
  label: string;
  unitId: string;
  kind: MetricKind;
  icon?: string;
}>;

export type SourceKind = 'game-data' | 'player-setting' | 'model-rule' | 'solver' | 'model-processing';

export type SourceDefinition = Readonly<{
  id: string;
  label: string;
  kind: SourceKind;
  version?: string;
}>;

export type ConditionDefinition = Readonly<{
  id: string;
  label: string;
}>;

export type ArithmeticOperator = 'add' | 'subtract' | 'multiply' | 'divide' | 'min' | 'max';

export type RoundingMode = 'nearest' | 'floor' | 'ceil';

export type RoundingRule = Readonly<{
  mode: RoundingMode;
  digits: number;
  label: string;
}>;

export type Expression =
  | Readonly<{ kind: 'input'; metricId: string }>
  | Readonly<{ kind: 'constant'; quantity: Quantity; visible: boolean }>
  | Readonly<{ kind: 'operation'; operator: ArithmeticOperator; operands: readonly Expression[] }>
  | Readonly<{ kind: 'convert'; operand: Expression; unitId: string }>
  | Readonly<{ kind: 'round'; operand: Expression; rule: RoundingRule }>
  | Readonly<{ kind: 'conditional'; conditionId: string; whenTrue: Expression; whenFalse: Expression }>;

export type FormulaDefinition = Readonly<{
  id: string;
  metricId: string;
  expression: Expression;
  outputUnitId?: string;
  ruleSourceId?: string;
  displayRounding?: RoundingRule;
}>;

export type FactBinding = Readonly<{
  kind: 'fact';
  metricId: string;
  value: CalculationValue;
  sourceId: string;
}>;

export type TraceBinding = Readonly<{
  kind: 'trace';
  metricId: string;
  trace: CalculationTrace;
}>;

export type CalculationBinding = FactBinding | TraceBinding;

export type ConditionBinding = Readonly<{
  id: string;
  value: boolean;
  sourceId: string;
}>;

export type EvaluationNode = Readonly<{
  expression: Expression;
  result: CalculationValue;
  operands: readonly EvaluationNode[];
  selectedBranch?: 'whenTrue' | 'whenFalse';
}>;

export type TraceCoverage = Readonly<{
  level: 'full' | 'partial' | 'missing';
  mode: 'native' | 'adapter';
  missingMetricIds?: readonly string[];
}>;

export type CalculationTraceInput = Readonly<{
  metricId: string;
  binding: CalculationBinding;
}>;

export type CalculationTrace = Readonly<{
  formulaId: string;
  metricId: string;
  root: EvaluationNode;
  result: CalculationValue;
  displayResult: CalculationValue;
  inputs: readonly CalculationTraceInput[];
  conditions: readonly ConditionBinding[];
  coverage: TraceCoverage;
}>;

export type VisualExpression =
  | Readonly<{ kind: 'metric'; metricId: string; label: string }>
  | Readonly<{ kind: 'quantity'; quantity: Quantity }>
  | Readonly<{ kind: 'unknown'; unitId: string; reason: string }>
  | Readonly<{ kind: 'operation'; operator: ArithmeticOperator; operands: readonly VisualExpression[] }>
  | Readonly<{ kind: 'convert'; operand: VisualExpression; unitId: string; unitSymbol: string }>
  | Readonly<{ kind: 'round'; operand: VisualExpression; rule: RoundingRule }>;

export type CalculationDocumentFact = Readonly<{
  metricId: string;
  label: string;
  value: CalculationValue;
  sourceId: string;
  sourceLabel: string;
}>;

export type CalculationDocumentCondition = Readonly<{
  id: string;
  label: string;
  value: boolean;
  sourceId: string;
  sourceLabel: string;
}>;

export type CalculationDocumentStep = Readonly<{
  formulaId: string;
  metricId: string;
  title: string;
  symbolic: VisualExpression;
  substitution: VisualExpression;
  exactResult: CalculationValue;
  displayResult: CalculationValue;
  conditions: readonly CalculationDocumentCondition[];
  ruleSourceId?: string;
  ruleSourceLabel?: string;
  displayRounding?: RoundingRule;
  coverage: TraceCoverage;
}>;

export type CalculationDocument = Readonly<{
  metricId: string;
  title: string;
  result: CalculationValue;
  displayResult: CalculationValue;
  steps: readonly CalculationDocumentStep[];
  facts: readonly CalculationDocumentFact[];
  coverage: TraceCoverage;
}>;

export type TraceValidationIssue = Readonly<{
  code: 'missing-formula' | 'result-mismatch' | 'display-mismatch' | 'metric-mismatch' | 'nested-trace-invalid';
  formulaId: string;
  message: string;
}>;

export const isUnknown = (value: CalculationValue): value is UnknownValue => value.kind === 'unknown';
