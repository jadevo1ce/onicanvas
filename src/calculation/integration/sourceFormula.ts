import type {
  CalculationTrace,
  EvaluationNode,
  Expression,
  FactBinding,
  Quantity,
  UnitDefinition,
} from '../../explain/core/model';
import { createDefaultUnitRegistry, divideUnits, multiplyUnits, sameDimension } from '../../explain/core/units';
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

type SensibleSegment = Readonly<{
  fromC: number;
  toC: number;
  flowGs: number;
  specificHeatCapacity: number;
}>;
const HEAT_RATE = 'kDTU/second/process';
const MASS_RATE = 'g/second/process';
const CAPACITY = 'temperature-change-specific-heat';
const PHASE_CAPACITY = 'transition-specific-heat';

// Provider units are expressed per kg, but the registry's mass rate is in
// kg/cycle. One cycle has exactly 600 seconds. Never infer this ratio from a
// close float, or extend it to unrelated units with a similar numeric scale.
let thermalUnits: Map<string, UnitDefinition> | undefined;
function exactDimension(left: UnitDefinition, right: UnitDefinition): boolean {
  return Object.keys(left.dimension).length === Object.keys(right.dimension).length
    && Object.entries(right.dimension).every(([axis, power]) => left.dimension[axis as keyof UnitDefinition['dimension']] === power);
}

function thermalUnit(unit: UnitDefinition): UnitDefinition | undefined {
  if (!thermalUnits) {
    const registry = createDefaultUnitRegistry();
    const units = [registry.get(HEAT_RATE), registry.get(MASS_RATE), registry.get('celsius')];
    for (const id of [CAPACITY, PHASE_CAPACITY]) {
      units.push({
        id, symbol: 'kDTU/(kg·°C)', dimension: { heat: 1, mass: -1, temperature: -1 },
        scale: 1 / 600, exactScale: { numerator: '1', denominator: '600' },
      });
    }
    thermalUnits = new Map(units.map((definition) => [definition.id, definition]));
  }
  const expected = thermalUnits.get(unit.id);
  if (!expected?.exactScale || unit.scale !== expected.scale || unit.exactScale === null
    || 'offset' in unit || !exactDimension(unit, expected)
    || (unit.exactScale !== undefined && compareRational(unit.exactScale, expected.exactScale) !== 0)) return undefined;
  return expected;
}

// Pair each fact with its provider, source and unit. Matching only the broad
// source kind would also admit a setting substituted for a game constant.
function thermalFact(
  binding: FactBinding, kind: string, segments: readonly SensibleSegment[],
): ExactQuantity | undefined {
  if (binding.value.kind !== 'quantity') return undefined;
  const { metricId: id, sourceId } = binding;
  const { unit, value } = binding.value;
  const provider = id.split('.')[0];
  const fact = (source: string, expectedKind: string, unitId: string, exact = rationalFromNumber(value)) => {
    const checked = thermalUnit(unit);
    return sourceId === `${provider}.source.${source}` && kind === expectedKind && checked?.id === unitId
      && exact ? { value: exact, unit: checked } : undefined;
  };
  switch (id) {
    case 'temperature-change.material.input-rate': return fact('mass-conservation', 'model-rule', MASS_RATE);
    case 'temperature-change.heat.specific-capacity': return fact('game-data', 'game-data', CAPACITY);
    case 'thermal-transition.port.input.material.rate': return fact('game-data', 'game-data', MASS_RATE);
    case 'thermal-transition.heat.specific-capacity': return fact('game-data', 'game-data', PHASE_CAPACITY);
    case 'thermal-transition.temperature.phase.hysteresis': return fact('model-rule', 'model-rule', 'celsius');
    case 'thermal-transition.temperature.phase.game-point':
    case 'thermal-transition.temperature.input.maximum':
    case 'thermal-transition.temperature.input.minimum': return fact('game-data', 'game-data', 'celsius');
    case 'temperature-change.temperature.input.requested':
    case 'temperature-change.temperature.output.requested':
    case 'thermal-transition.temperature.input.requested':
    case 'thermal-transition.temperature.phase.setting': return fact('current-setting', 'player-setting', 'celsius');
  }
  const match = /^temperature-change\.heat\.(input|output)\.segment\.(\d+)\.(flow|specific-capacity|temperature-difference)$/.exec(id);
  if (!match) return undefined;
  const step = segments[Number(match[2])];
  if (!step) return undefined;
  if (match[3] === 'flow') return value === step.flowGs ? fact('mass-conservation', 'model-rule', MASS_RATE) : undefined;
  if (match[3] === 'specific-capacity') {
    return value === step.specificHeatCapacity ? fact('game-data', 'game-data', CAPACITY) : undefined;
  }
  // The trace stores Math.abs(toC - fromC), which already rounded once.
  // Check that witness, then subtract the actual endpoints over the rationals.
  const from = rationalFromNumber(step.fromC), to = rationalFromNumber(step.toC);
  if (!from || !to || value !== Math.abs(step.toC - step.fromC)
    || (match[1] === 'input' ? step.toC < step.fromC : step.toC > step.fromC)) return undefined;
  const delta = step.toC >= step.fromC ? subtractRational(to, from) : subtractRational(from, to);
  return delta && fact('current-setting', 'player-setting', 'celsius', delta);
}

function thermalFormula(trace: CalculationTrace, segments: readonly SensibleSegment[]): boolean {
  const id = trace.metricId;
  const expression = trace.root.expression;
  if (trace.formulaId !== `formula.${id}` || trace.result.kind !== 'quantity'
    || !Number.isFinite(trace.result.value) || trace.coverage.missingMetricIds?.length
    || trace.inputs.length > MAX_NODES || trace.conditions.length > 1) return false;
  const isInput = (e: Expression, key: string) => e.kind === 'input' && e.metricId === key;
  const inputs = (e: Expression, op: string, keys: string[]) => e.kind === 'operation' && e.operator === op
    && e.operands.length === keys.length && keys.every((key, i) => isInput(e.operands[i], key));
  const unitId = thermalUnit(trace.result.unit)?.id;
  const direction = id.includes('.heat.input.') ? 'input' : 'output';
  const prefix = `temperature-change.heat.${direction}`;
  const difference = (e: Expression, start: string, end: string) =>
    inputs(e, 'subtract', direction === 'input' ? [end, start] : [start, end]);
  const positivePart = expression.kind === 'operation' && expression.operator === 'max'
    && expression.operands.length === 2 && expression.operands[0].kind === 'constant'
    && expression.operands[0].quantity.value === 0 ? expression.operands[1] : undefined;
  if (unitId === HEAT_RATE) {
    if (id === `${prefix}.sensible`) return inputs(expression, 'multiply', [
      'temperature-change.material.input-rate', 'temperature-change.heat.specific-capacity', `${prefix}.temperature-difference`,
    ]);
    if (id === `${prefix}.segmented-total`) return segments.length > 0 && segments.length <= MAX_NODES
      && inputs(expression, 'add', segments.map((_, index) => `${prefix}.segment.${index}.sensible`));
    const segment = /^temperature-change\.heat\.(input|output)\.segment\.\d+\.sensible$/.test(id);
    if (segment) {
      const base = id.slice(0, -'sensible'.length);
      return inputs(expression, 'multiply', ['flow', 'specific-capacity', 'temperature-difference'].map((key) => base + key));
    }
    if (id !== `thermal-transition.heat.${direction}.rate` || positivePart?.kind !== 'convert'
      || positivePart.unitId !== HEAT_RATE) return false;
    const product = positivePart.operand;
    return product.kind === 'operation' && product.operator === 'multiply' && product.operands.length === 3
      && isInput(product.operands[0], 'thermal-transition.port.input.material.rate')
      && isInput(product.operands[1], 'thermal-transition.heat.specific-capacity')
      && ['default', 'result'].some((suffix) => difference(product.operands[2],
        'thermal-transition.temperature.input.result', `thermal-transition.temperature.phase.${suffix}`));
  }
  if (unitId !== 'celsius') return false;
  if (id === `${prefix}.temperature-difference`) return !!positivePart && difference(positivePart,
    'temperature-change.temperature.input', 'temperature-change.temperature.output');
  if (id === 'temperature-change.temperature.input' || id === 'temperature-change.temperature.output') {
    return isInput(expression, `${id}.requested`);
  }
  const phase = 'thermal-transition.temperature.phase';
  if (id === `${phase}.default`) return inputs(expression, 'add', [`${phase}.game-point`, `${phase}.hysteresis`]);
  if (id === `${phase}.result`) return isInput(expression, `${phase}.setting`)
    || (expression.kind === 'conditional' && expression.conditionId === 'thermal-transition.condition.phase-override'
      && isInput(expression.whenTrue, `${phase}.setting`) && isInput(expression.whenFalse, `${phase}.default`));
  if (id !== 'thermal-transition.temperature.input.result') return false;
  // The provider first caps the requested temperature, then applies the floor.
  let temperature = expression;
  for (const [op, bound] of [['max', 'minimum'], ['min', 'maximum']]) {
    if (temperature.kind === 'operation' && temperature.operator === op) {
      if (temperature.operands.length !== 2 || !isInput(temperature.operands[1],
        `thermal-transition.temperature.input.${bound}`)) return false;
      temperature = temperature.operands[0];
    }
  }
  return isInput(temperature, 'thermal-transition.temperature.input.requested');
}

function validThermalNode(node: EvaluationNode, trace: CalculationTrace): boolean {
  const { result, expression, operands } = node;
  if (result.kind !== 'quantity' || trace.result.kind !== 'quantity' || !Number.isFinite(result.value)
    || result.unit.exactScale === null || 'offset' in result.unit) return false;
  // A native trace retains the expression and quantity objects it actually
  // evaluated. A detached substitution cannot attest the selected formula.
  if (expression.kind === 'operation' && operands.some((child, i) => child.expression !== expression.operands[i])) return false;
  if (expression.kind === 'operation' && expression.operator === 'multiply') {
    const capacity = trace.metricId.startsWith('temperature-change.') ? CAPACITY : PHASE_CAPACITY;
    // Existing traces had no 1/600 declaration on specific heat. Their
    // derived intermediate scale is checked but never used to form the proof.
    const stored = result.unit.exactScale;
    const previous = multiplyRational({ numerator: '3', denominator: '5' }, rationalFromNumber(1 / 600)!);
    return result.unit.id === `((${MASS_RATE}*${capacity})*celsius)`
      && result.unit.scale === 0.6 * (1 / 600) && exactDimension(result.unit, trace.result.unit)
      && !!stored && !!previous && (compareRational(stored, previous) === 0
        || compareRational(stored, { numerator: '1', denominator: '1000' }) === 0);
  }
  const checked = thermalUnit(result.unit);
  if (!checked) return false;
  if (expression.kind === 'input') return operands.length === 0;
  if (expression.kind === 'constant' && (operands.length || result !== expression.quantity)) return false;
  if (expression.kind === 'convert' && operands[0]?.expression !== expression.operand) return false;
  return checked.id === (expression.kind === 'operation' && expression.operator === 'subtract'
    ? 'celsius' : trace.result.unit.id);
}

/** Opt-in physical heat only. A pending graph result or a solver basis is not a heat measurement. */
export function replayThermalSourceQuantity(
  calculated: CalculatedQuantity,
  projector: CalculationEvidenceProjector,
  segments: readonly SensibleSegment[] = [],
): SourceFormulaCoefficient | undefined {
  try {
    if (!Array.isArray(segments) || segments.length > MAX_NODES) return undefined;
    return replay(calculated, projector, segments);
  } catch {
    return undefined;
  }
}

/**
 * Replays native source arithmetic, not the already-rounded solver result.
 * Facts retain their exact IEEE values; only explicit unit definitions carry a
 * declared rational scale. Unsupported/debt/solver evidence stays unknown.
 */
export function replaySourceQuantity(
  calculated: CalculatedQuantity,
  projector: CalculationEvidenceProjector,
): SourceFormulaCoefficient | undefined {
  return replay(calculated, projector);
}

function replay(
  calculated: CalculatedQuantity,
  projector: CalculationEvidenceProjector,
  thermal?: readonly SensibleSegment[],
): SourceFormulaCoefficient | undefined {
  let evidence: ReturnType<CalculationEvidenceProjector['evidence']>;
  try { evidence = projector.evidence(calculated.evidenceKey); }
  catch { return undefined; }
  if (calculated.exact.kind !== 'quantity' || !Number.isFinite(calculated.exact.value) || evidence.coverage.mode !== 'native'
    || evidence.coverage.level !== 'full' || (evidence.kind !== 'direct' && evidence.kind !== 'formula')) return undefined;
  if (thermal && (evidence.kind !== 'formula' || evidence.key !== calculated.evidenceKey
    || calculated.key !== evidence.key || evidence.trace.metricId !== evidence.key
    || evidence.coverage.missingMetricIds?.length
    || thermalUnit(calculated.exact.unit)?.id !== HEAT_RATE
    || evidence.trace.result.kind !== 'quantity' || evidence.trace.result.value !== calculated.exact.value
    || !/^(temperature-change\.heat\.(input|output)\.(sensible|segmented-total)|thermal-transition\.heat\.(input|output)\.rate)$/.test(evidence.key))) return undefined;
  const sourceIds = new Set<string>();
  const active = new Set<CalculationTrace>();
  const completed = new Map<CalculationTrace, ExactQuantity>();
  let nodes = 0;

  const traceQuantity = (trace: CalculationTrace): ExactQuantity | undefined => {
    if (trace.coverage.mode !== 'native' || trace.coverage.level !== 'full'
      || trace.result.kind !== 'quantity' || active.has(trace)) return undefined;
    const previous = completed.get(trace);
    if (previous) return previous;
    if (thermal && !thermalFormula(trace, thermal)) return undefined;
    active.add(trace);
    const bindings = new Map(trace.inputs.map((input) => [input.metricId, input.binding]));
    if (thermal && bindings.size !== trace.inputs.length) return undefined;
    const evaluate = (node: EvaluationNode): ExactQuantity | undefined => {
      if (++nodes > MAX_NODES || node.result.kind !== 'quantity' || node.operands.length > MAX_NODES - nodes) return undefined;
      const expression = node.expression;
      if (thermal && !validThermalNode(node, trace)) return undefined;
      if (expression.kind === 'constant') return literal(expression.quantity);
      if (expression.kind === 'input') {
        const binding = bindings.get(expression.metricId);
        if (!binding || binding.metricId !== expression.metricId) return undefined;
        if (thermal && (binding.kind === 'trace' ? binding.trace.metricId !== binding.metricId
          || node.result !== binding.trace.result : binding.kind !== 'fact' || node.result !== binding.value)) return undefined;
        if (binding.kind === 'trace') return traceQuantity(binding.trace);
        if (binding.value.kind !== 'quantity') return undefined;
        const sourceKind = projector.sourceKind?.(binding.sourceId);
        if (sourceKind == null || sourceKind === 'solver') return undefined;
        sourceIds.add(binding.sourceId);
        return thermal ? thermalFact(binding, sourceKind, thermal) : literal(binding.value);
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
        if (thermal && (condition.sourceId !== 'thermal-transition.source.current-setting'
          || sourceKind !== 'player-setting' || typeof condition.value !== 'boolean'
          || node.operands[0].expression !== expression[expected])) return undefined;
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
