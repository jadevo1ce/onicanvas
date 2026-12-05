import type {
  CalculationTrace,
  EvaluationNode,
  Quantity,
  UnitDefinition,
} from '../../explain/core/model';
import { divideUnits, multiplyUnits, sameDimension } from '../../explain/core/units';
import {
  addRational,
  compareRational,
  divideRational,
  multiplyRational,
  rationalApproximation,
  rationalFromNumber,
  roundRational,
  subtractRational,
  type SourceRational,
} from '../../explain/core/rational';
import type { CalculatedQuantity, CalculationEvidenceProjector } from '../runtime/types';

type ExactQuantity = Readonly<{ value: SourceRational; unit: UnitDefinition }>;
export type SourceFormulaCoefficient = Readonly<{
  value: SourceRational;
  provenance: Readonly<{
    kind: 'native-fact' | 'native-formula';
    evidenceKey: string;
    sourceIds: readonly string[];
  }>;
}>;

const MAX_NODES = 512;
const scaleOf = (unit: UnitDefinition): SourceRational | undefined => (
  unit.exactScale === null ? undefined : unit.exactScale ?? rationalFromNumber(unit.scale)
);
const literal = (value: Quantity): ExactQuantity | undefined => {
  const rational = rationalFromNumber(value.value);
  return rational && { value: rational, unit: value.unit };
};
const convert = (value: ExactQuantity, target: UnitDefinition): ExactQuantity | undefined => {
  if (!sameDimension(value.unit.dimension, target.dimension)) return undefined;
  const sourceScale = scaleOf(value.unit), targetScale = scaleOf(target);
  if (!sourceScale || !targetScale) return undefined;
  const factor = divideRational(sourceScale, targetScale);
  const result = factor && multiplyRational(value.value, factor);
  return result && { value: result, unit: target };
};

/**
 * Replays native source arithmetic, not the already-rounded solver result.
 * Facts retain their exact IEEE values; only explicit unit definitions carry a
 * declared rational scale. Unsupported/debt/solver evidence stays unknown.
 */
export function replaySourceQuantity(
  calculated: CalculatedQuantity,
  projector: CalculationEvidenceProjector,
): SourceFormulaCoefficient | undefined {
  let evidence: ReturnType<CalculationEvidenceProjector['evidence']>;
  try { evidence = projector.evidence(calculated.evidenceKey); }
  catch { return undefined; }
  if (calculated.exact.kind !== 'quantity' || evidence.coverage.mode !== 'native'
    || evidence.coverage.level !== 'full' || (evidence.kind !== 'direct' && evidence.kind !== 'formula')) return undefined;
  const sourceIds = new Set<string>();
  const active = new Set<CalculationTrace>();
  const completed = new Map<CalculationTrace, ExactQuantity>();
  let nodes = 0;

  const traceQuantity = (trace: CalculationTrace): ExactQuantity | undefined => {
    if (trace.coverage.mode !== 'native' || trace.coverage.level !== 'full'
      || trace.result.kind !== 'quantity' || active.has(trace)) return undefined;
    const previous = completed.get(trace);
    if (previous) return previous;
    active.add(trace);
    const bindings = new Map(trace.inputs.map((input) => [input.metricId, input.binding]));
    const evaluate = (node: EvaluationNode): ExactQuantity | undefined => {
      if (++nodes > MAX_NODES || node.result.kind !== 'quantity' || node.operands.length > MAX_NODES - nodes) return undefined;
      const expression = node.expression;
      if (expression.kind === 'constant') return literal(expression.quantity);
      if (expression.kind === 'input') {
        const binding = bindings.get(expression.metricId);
        if (!binding || binding.metricId !== expression.metricId) return undefined;
        if (binding.kind === 'trace') return traceQuantity(binding.trace);
        if (binding.value.kind !== 'quantity') return undefined;
        const sourceKind = projector.sourceKind?.(binding.sourceId);
        if (sourceKind == null || sourceKind === 'solver') return undefined;
        sourceIds.add(binding.sourceId);
        return literal(binding.value);
      }
      if (expression.kind === 'round') {
        if (node.operands.length !== 1) return undefined;
        const operand = evaluate(node.operands[0]);
        const value = operand && roundRational(operand.value, expression.rule.digits, expression.rule.mode);
        // At half-step boundaries the display evaluator's IEEE guard can pick
        // a different step. Do not certify such an ambiguous replay.
        if (!operand || !value || rationalApproximation(value) !== node.result.value) return undefined;
        return { value, unit: operand.unit };
      }
      if (expression.kind === 'conditional') {
        const condition = trace.conditions.find((item) => item.id === expression.conditionId);
        const expected = condition?.value ? 'whenTrue' : 'whenFalse';
        if (!condition || node.selectedBranch !== expected || node.operands.length !== 1) return undefined;
        const sourceKind = projector.sourceKind?.(condition.sourceId);
        if (sourceKind == null || sourceKind === 'solver') return undefined;
        sourceIds.add(condition.sourceId);
        return evaluate(node.operands[0]);
      }
      if (expression.kind === 'convert') {
        if (node.operands.length !== 1 || node.result.unit.id !== expression.unitId) return undefined;
        const operand = evaluate(node.operands[0]);
        return operand && convert(operand, node.result.unit);
      }
      const operands = node.operands.map(evaluate);
      if (operands.length === 0 || node.operands.length !== expression.operands.length
        || operands.some((value) => value == null)
        || (expression.operator === 'subtract' && operands.length !== 2)) return undefined;
      const first = operands[0]!;
      if (expression.operator === 'multiply') {
        let result: ExactQuantity | undefined = first;
        for (const next of operands.slice(1)) {
          const product: SourceRational | undefined = result && multiplyRational(result.value, next!.value);
          if (!result || !product) return undefined;
          result = { value: product, unit: multiplyUnits(result.unit, next!.unit) };
        }
        return result;
      }
      if (expression.operator === 'divide') {
        if (operands.length !== 2) return undefined;
        const quotient = divideRational(first.value, operands[1]!.value);
        return quotient && { value: quotient, unit: divideUnits(first.unit, operands[1]!.unit) };
      }
      const normalized = operands.map((operand) => convert(operand!, first.unit));
      if (normalized.some((value) => value == null)) return undefined;
      let result = normalized[0]!.value;
      for (const next of normalized.slice(1)) {
        if (expression.operator === 'min' || expression.operator === 'max') {
          const comparison = compareRational(result, next!.value);
          if (comparison == null) return undefined;
          if ((expression.operator === 'min' && comparison > 0) || (expression.operator === 'max' && comparison < 0)) {
            result = next!.value;
          }
        } else {
          const updated = expression.operator === 'add'
            ? addRational(result, next!.value) : subtractRational(result, next!.value);
          if (!updated) return undefined;
          result = updated;
        }
      }
      return { value: result, unit: first.unit };
    };
    const root = evaluate(trace.root);
    const result = root && convert(root, trace.result.unit);
    active.delete(trace);
    if (result) completed.set(trace, result);
    return result;
  };

  let result: ExactQuantity | undefined;
  if (evidence.kind === 'direct') {
    if (evidence.sourceKind === 'solver' || evidence.exact.kind !== 'quantity') return undefined;
    sourceIds.add(evidence.sourceId);
    result = literal(evidence.exact);
  } else {
    result = traceQuantity(evidence.trace);
  }
  const canonical = result && convert(result, calculated.exact.unit);
  if (!canonical) return undefined;
  const approximate = rationalApproximation(canonical.value);
  const tolerance = 64 * Number.EPSILON * Math.max(1, nodes)
    * Math.max(1, Math.abs(calculated.exact.value));
  // This is only a drift guard. No rounding or tolerance enters the returned
  // rational or the integer equation built from it.
  if (approximate == null || Math.abs(approximate - calculated.exact.value) > tolerance) return undefined;
  return Object.freeze({
    value: canonical.value,
    provenance: Object.freeze({
      kind: evidence.kind === 'direct' ? 'native-fact' : 'native-formula',
      evidenceKey: evidence.key,
      sourceIds: Object.freeze([...sourceIds].sort()),
    }),
  });
}
