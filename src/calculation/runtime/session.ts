import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  convertQuantity,
  isUnknown,
  projectCalculationDocument,
  sameDimension,
  type CalculationDocument,
  type CalculationTrace,
  type CalculationValue,
  type ConditionDefinition,
  type MetricDefinition,
  type SourceDefinition,
  type TraceCoverage,
} from '../../explain/core';
import type {
  CalculatedQuantity,
  EvidenceKey,
  NativeCalculationEvidence,
  SolverEvidenceRef,
} from './types';

const FULL_NATIVE: TraceCoverage = Object.freeze({ level: 'full', mode: 'native' });
const MISSING_ADAPTER: TraceCoverage = Object.freeze({ level: 'missing', mode: 'adapter' });

export class CalculationSession {
  readonly semantics: SemanticRegistry;
  readonly formulas: FormulaRegistry;
  readonly engine: ExplainEngine;
  private readonly evidenceByKey = new Map<EvidenceKey, NativeCalculationEvidence>();

  constructor(readonly providerId: string, semantics = new SemanticRegistry()) {
    if (!providerId.trim()) throw new Error('Calculation session provider id is required');
    this.semantics = semantics;
    this.formulas = new FormulaRegistry(semantics);
    this.engine = new ExplainEngine(semantics, this.formulas);
  }

  registerMetric(definition: MetricDefinition): MetricDefinition {
    return this.semantics.registerMetric(definition);
  }

  registerSource(definition: SourceDefinition): SourceDefinition {
    return this.semantics.registerSource(definition);
  }

  registerCondition(definition: ConditionDefinition): ConditionDefinition {
    return this.semantics.registerCondition(definition);
  }

  private add(evidence: NativeCalculationEvidence): CalculatedQuantity {
    if (!evidence.key.trim()) throw new Error('Evidence key is required');
    if (this.evidenceByKey.has(evidence.key)) throw new Error(`Duplicate evidence key: ${evidence.key}`);
    this.evidenceByKey.set(evidence.key, evidence);
    const exact = evidence.kind === 'formula' ? evidence.trace.result : evidence.exact;
    const display = evidence.kind === 'formula' ? evidence.trace.displayResult : evidence.display;
    return Object.freeze({ key: evidence.key, exact, display, evidenceKey: evidence.key });
  }

  private assertMetricValue(metricId: string, value: CalculationValue): void {
    const metric = this.semantics.metric(metricId);
    const expected = this.semantics.units.get(metric.unitId);
    if (isUnknown(value)) {
      const actual = this.semantics.units.get(value.unitId);
      if (!sameDimension(actual.dimension, expected.dimension)) {
        throw new Error(`Unknown value unit mismatch for ${metric.label}: ${actual.symbol} and ${expected.symbol}`);
      }
      return;
    }
    convertQuantity(value, expected);
  }

  direct(metricId: string, value: CalculationValue, sourceId: string, display: CalculationValue = value): CalculatedQuantity {
    const metric = this.semantics.metric(metricId);
    const source = this.semantics.source(sourceId);
    this.assertMetricValue(metricId, value);
    this.assertMetricValue(metricId, display);
    return this.add(Object.freeze({
      kind: 'direct',
      key: metricId,
      metricId,
      label: metric.label,
      exact: value,
      display,
      sourceId,
      sourceLabel: source.label,
      sourceKind: source.kind,
      coverage: FULL_NATIVE,
    }));
  }

  fromTrace(trace: CalculationTrace): CalculatedQuantity {
    this.semantics.metric(trace.metricId);
    this.assertMetricValue(trace.metricId, trace.result);
    this.assertMetricValue(trace.metricId, trace.displayResult);
    if (!this.formulas.has(trace.formulaId)) {
      throw new Error(`Trace formula is not registered in this session: ${trace.formulaId}`);
    }
    return this.add(Object.freeze({
      kind: 'formula',
      key: trace.metricId,
      trace,
      coverage: trace.coverage,
    }));
  }

  solver(
    key: string,
    exact: CalculationValue,
    ref: SolverEvidenceRef,
    display: CalculationValue = exact,
    coverage: TraceCoverage = FULL_NATIVE,
  ): CalculatedQuantity {
    return this.add(Object.freeze({ kind: 'solver', key, exact, display, ref, coverage }));
  }

  unexplained(args: Readonly<{
    key: string;
    exact: CalculationValue;
    display?: CalculationValue;
    reasonCode: string;
    reasonLabel: string;
    owner: string;
    expiresAtPhase: string;
  }>): CalculatedQuantity {
    if (!args.reasonCode.trim() || !args.reasonLabel.trim() || !args.owner.trim() || !args.expiresAtPhase.trim()) {
      throw new Error('Unexplained evidence requires reason, owner and expiry phase');
    }
    return this.add(Object.freeze({
      kind: 'unexplained',
      key: args.key,
      exact: args.exact,
      display: args.display ?? args.exact,
      reasonCode: args.reasonCode,
      reasonLabel: args.reasonLabel,
      owner: args.owner,
      expiresAtPhase: args.expiresAtPhase,
      coverage: MISSING_ADAPTER,
    }));
  }

  evidence(key: EvidenceKey): NativeCalculationEvidence {
    const evidence = this.evidenceByKey.get(key);
    if (!evidence) throw new Error(`Unknown evidence key for ${this.providerId}: ${key}`);
    return evidence;
  }

  allEvidence(): readonly NativeCalculationEvidence[] {
    return Object.freeze([...this.evidenceByKey.values()]);
  }

  sourceKind(sourceId: string): SourceDefinition['kind'] | undefined {
    return this.semantics.hasSource(sourceId) ? this.semantics.source(sourceId).kind : undefined;
  }

  projectFormula(key: EvidenceKey): CalculationDocument | undefined {
    const evidence = this.evidence(key);
    return evidence.kind === 'formula' ? projectCalculationDocument(evidence.trace, this.engine) : undefined;
  }
}
