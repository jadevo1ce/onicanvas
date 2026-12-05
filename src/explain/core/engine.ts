import type {
  CalculationBinding,
  CalculationTrace,
  CalculationValue,
  ConditionBinding,
  EvaluationNode,
  Expression,
  FactBinding,
  FormulaDefinition,
  Quantity,
  TraceBinding,
  TraceCoverage,
  UnknownValue,
} from './model';
import { isUnknown } from './model';
import { FormulaRegistry, SemanticRegistry } from './registry';
import { convertQuantity, divideUnits, multiplyUnits, quantity, sameDimension } from './units';
import { applyRounding } from './rounding';

export type EvaluationContext = Readonly<{
  values: Readonly<Record<string, CalculationBinding>>;
  conditions?: Readonly<Record<string, ConditionBinding>>;
  coverage?: TraceCoverage;
}>;

export type ExpressionEvaluation = Readonly<{
  root: EvaluationNode;
  inputs: readonly Readonly<{ metricId: string; binding: CalculationBinding }>[];
  conditions: readonly ConditionBinding[];
}>;

const DEFAULT_COVERAGE: TraceCoverage = Object.freeze({ level: 'full', mode: 'native' });

function unknown(unitId: string, reason: string): UnknownValue {
  return Object.freeze({ kind: 'unknown', unitId, reason });
}

function convertValue(value: CalculationValue, unitId: string, semantics: SemanticRegistry): CalculationValue {
  if (isUnknown(value)) return unknown(unitId, value.reason);
  return convertQuantity(value, semantics.units.get(unitId));
}

function evaluateOperation(expression: Extract<Expression, { kind: 'operation' }>, operands: readonly EvaluationNode[]): CalculationValue {
  const unknownOperand = operands.find((operand) => isUnknown(operand.result));
  if (unknownOperand && isUnknown(unknownOperand.result)) return unknownOperand.result;
  const values = operands.map((operand) => operand.result as Quantity);
  const first = values[0];
  if (!first) throw new Error(`${expression.operator} requires at least one operand`);

  if (expression.operator === 'add' || expression.operator === 'subtract' || expression.operator === 'min' || expression.operator === 'max') {
    for (const value of values.slice(1)) {
      if (!sameDimension(first.unit.dimension, value.unit.dimension)) {
        throw new Error(`${expression.operator} dimension mismatch: ${first.unit.symbol} and ${value.unit.symbol}`);
      }
    }
    const normalized = values.map((value) => convertQuantity(value, first.unit).value);
    if (expression.operator === 'add') return quantity(normalized.reduce((sum, value) => sum + value, 0), first.unit);
    if (expression.operator === 'subtract') return quantity(normalized[0] - normalized[1], first.unit);
    if (expression.operator === 'min') return quantity(Math.min(...normalized), first.unit);
    return quantity(Math.max(...normalized), first.unit);
  }

  if (expression.operator === 'multiply') {
    const result = values.slice(1).reduce(
      (current, value) => quantity(current.value * value.value, multiplyUnits(current.unit, value.unit)),
      first,
    );
    return result;
  }

  const divisor = values[1];
  if (Math.abs(divisor.value) <= Number.EPSILON) return unknown(`(${first.unit.id}/${divisor.unit.id})`, '除数为零');
  return quantity(first.value / divisor.value, divideUnits(first.unit, divisor.unit));
}

export class ExplainEngine {
  readonly formulas: FormulaRegistry;

  constructor(readonly semantics: SemanticRegistry, formulas?: FormulaRegistry) {
    this.formulas = formulas ?? new FormulaRegistry(semantics);
  }

  evaluateExpression(expression: Expression, context: EvaluationContext): ExpressionEvaluation {
    const usedInputs = new Map<string, CalculationBinding>();
    const usedConditions = new Map<string, ConditionBinding>();

    const evaluate = (expression: Expression): EvaluationNode => {
      if (expression.kind === 'constant') {
        return Object.freeze({ expression, result: expression.quantity, operands: Object.freeze([]) });
      }

      if (expression.kind === 'input') {
        const expected = this.semantics.metric(expression.metricId);
        const binding = context.values[expression.metricId];
        if (!binding) {
          return Object.freeze({
            expression,
            result: unknown(expected.unitId, `缺少“${expected.label}”`),
            operands: Object.freeze([]),
          });
        }
        if (binding.metricId !== expression.metricId) {
          throw new Error(`Binding metric mismatch: expected ${expression.metricId}, received ${binding.metricId}`);
        }
        if (binding.kind === 'trace' && binding.trace.metricId !== expression.metricId) {
          throw new Error(`Nested trace metric mismatch: expected ${expression.metricId}, received ${binding.trace.metricId}`);
        }
        const value = binding.kind === 'fact' ? binding.value : binding.trace.result;
        if (isUnknown(value)) {
          const unknownUnit = this.semantics.units.get(value.unitId);
          const expectedUnit = this.semantics.units.get(expected.unitId);
          if (!sameDimension(unknownUnit.dimension, expectedUnit.dimension)) {
            throw new Error(`Unknown binding unit mismatch for ${expected.label}: ${unknownUnit.symbol} and ${expectedUnit.symbol}`);
          }
        } else {
          convertQuantity(value, this.semantics.units.get(expected.unitId));
        }
        if (binding.kind === 'fact') this.semantics.source(binding.sourceId);
        usedInputs.set(expression.metricId, binding);
        return Object.freeze({ expression, result: value, operands: Object.freeze([]) });
      }

      if (expression.kind === 'conditional') {
        this.semantics.condition(expression.conditionId);
        const condition = context.conditions?.[expression.conditionId];
        if (!condition) throw new Error(`Missing condition binding: ${expression.conditionId}`);
        this.semantics.source(condition.sourceId);
        usedConditions.set(condition.id, condition);
        const selectedBranch = condition.value ? 'whenTrue' : 'whenFalse';
        const selected = evaluate(condition.value ? expression.whenTrue : expression.whenFalse);
        return Object.freeze({ expression, result: selected.result, operands: Object.freeze([selected]), selectedBranch });
      }

      if (expression.kind === 'round') {
        const operand = evaluate(expression.operand);
        const result = isUnknown(operand.result)
          ? operand.result
          : quantity(applyRounding(operand.result.value, expression.rule), operand.result.unit);
        return Object.freeze({ expression, result, operands: Object.freeze([operand]) });
      }

      if (expression.kind === 'convert') {
        const operand = evaluate(expression.operand);
        const result = convertValue(operand.result, expression.unitId, this.semantics);
        return Object.freeze({ expression, result, operands: Object.freeze([operand]) });
      }

      const operands = expression.operands.map(evaluate);
      return Object.freeze({
        expression,
        result: evaluateOperation(expression, operands),
        operands: Object.freeze(operands),
      });
    };

    const root = evaluate(expression);
    return Object.freeze({
      root,
      inputs: Object.freeze([...usedInputs.entries()].map(([metricId, binding]) => Object.freeze({ metricId, binding }))),
      conditions: Object.freeze([...usedConditions.values()]),
    });
  }

  evaluateFormula(formulaOrId: FormulaDefinition | string, context: EvaluationContext): CalculationTrace {
    const formulaId = typeof formulaOrId === 'string' ? formulaOrId : formulaOrId.id;
    if (!this.formulas.has(formulaId)) throw new Error(`Formula must be registered before evaluation: ${formulaId}`);
    const formula = this.formulas.get(formulaId);
    const metric = this.semantics.metric(formula.metricId);
    const evaluation = this.evaluateExpression(formula.expression, context);
    const root = evaluation.root;
    const outputUnitId = formula.outputUnitId ?? metric.unitId;
    const result = convertValue(root.result, outputUnitId, this.semantics);
    const displayResult = formula.displayRounding && !isUnknown(result)
      ? quantity(applyRounding(result.value, formula.displayRounding), result.unit)
      : result;

    return Object.freeze({
      formulaId: formula.id,
      metricId: formula.metricId,
      root,
      result,
      displayResult,
      inputs: evaluation.inputs,
      conditions: evaluation.conditions,
      coverage: context.coverage ?? DEFAULT_COVERAGE,
    });
  }
}

export function fact(metricId: string, value: CalculationValue, sourceId: string): FactBinding {
  return Object.freeze({ kind: 'fact', metricId, value, sourceId });
}

export function derived(trace: CalculationTrace): TraceBinding {
  return Object.freeze({ kind: 'trace', metricId: trace.metricId, trace });
}

export function unknownValue(unitId: string, reason: string): UnknownValue {
  return unknown(unitId, reason);
}

export function condition(id: string, value: boolean, sourceId: string): ConditionBinding {
  return Object.freeze({ id, value, sourceId });
}
