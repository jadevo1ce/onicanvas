import type { CalculationValue } from '../../explain/core';
import { convertQuantity, quantitiesNear, sameDimension, validateCalculationTrace } from '../../explain/core';
import type {
  CalculatedQuantity,
  CalculationDiagnostic,
  CalculationRecipe,
  EdgeDisplayPolicy,
  ExplainedPort,
  ExplainedPortRole,
  PortContribution,
  ProcessCalculationBundle,
} from './types';
import { quantityValue } from './types';
import type { CalculationSession } from './session';
import type { ItemMaterialBinding } from '../../types';

function traceDependsOnMetric(trace: import('../../explain/core').CalculationTrace, metricId: string): boolean {
  return trace.inputs.some((input) => input.metricId === metricId
    || (input.binding.kind === 'trace' && traceDependsOnMetric(input.binding.trace, metricId)));
}

function assertNonEmpty(value: string, label: string): void {
  if (!value.trim()) throw new Error(`${label} is required`);
}

function assertEvidence(quantity: CalculatedQuantity, session: CalculationSession): void {
  const evidence = session.evidence(quantity.evidenceKey);
  const exact = evidence.kind === 'formula' ? evidence.trace.result : evidence.exact;
  if (quantityValue(quantity.exact) !== quantityValue(exact)) {
    throw new Error(`Evidence kind mismatch for ${quantity.key}`);
  }
  if (quantityValue(quantity.exact) && quantityValue(exact) && !quantitiesNear(quantity.exact, exact)) {
    throw new Error(`Evidence value mismatch for ${quantity.key}`);
  }
  if (!quantityValue(quantity.exact) && !quantityValue(exact)
    && (quantity.exact.unitId !== exact.unitId || quantity.exact.reason !== exact.reason)) {
    throw new Error(`Unknown evidence value mismatch for ${quantity.key}`);
  }
}

function assertDisplayUnit(
  value: CalculationValue,
  displayUnitId: string,
  session: CalculationSession,
  portKey: string,
): void {
  const target = session.semantics.units.get(displayUnitId);
  if (value.kind === 'quantity') {
    convertQuantity(value, target);
    return;
  }
  const source = session.semantics.units.get(value.unitId);
  if (!sameDimension(source.dimension, target.dimension)) {
    throw new Error(`Port ${portKey} display unit is incompatible with its player value`);
  }
}

export function createExplainedPort(args: Readonly<{
  portKey: string;
  direction: 'input' | 'output';
  materialId: string;
  playerValue: CalculatedQuantity;
  solverCoefficient: CalculatedQuantity;
  session: CalculationSession;
  itemMaterial?: ItemMaterialBinding;
  role?: ExplainedPortRole;
  temperature?: CalculatedQuantity;
  display?: EdgeDisplayPolicy;
  contributors?: readonly PortContribution[];
}>): ExplainedPort {
  assertNonEmpty(args.portKey, 'Port key');
  assertNonEmpty(args.materialId, 'Material id');
  const role = args.role ?? 'material';
  if (args.materialId === 'Heat' && role !== 'heat') {
    throw new Error(`Heat port ${args.portKey} must declare role=heat`);
  }
  if (args.display?.mode === 'normalized-ratio' && args.display.unitId !== 'g/second/process') {
    throw new Error(`Normalized-ratio port ${args.portKey} must use the canonical material mass-flow unit`);
  }
  if (role === 'heat' && args.display?.mode === 'normalized-ratio') {
    throw new Error(`Heat port ${args.portKey} cannot use normalized-ratio display`);
  }
  assertEvidence(args.playerValue, args.session);
  assertEvidence(args.solverCoefficient, args.session);
  if (args.playerValue.evidenceKey !== args.solverCoefficient.evidenceKey) {
    const playerEvidence = args.session.evidence(args.playerValue.evidenceKey);
    const solverEvidence = args.session.evidence(args.solverCoefficient.evidenceKey);
    const playerMetricId = playerEvidence.kind === 'formula'
      ? playerEvidence.trace.metricId
      : playerEvidence.kind === 'direct'
        ? playerEvidence.metricId
        : args.playerValue.key;
    const solverMetricId = solverEvidence.kind === 'formula'
      ? solverEvidence.trace.metricId
      : solverEvidence.kind === 'direct'
        ? solverEvidence.metricId
        : args.solverCoefficient.key;
    const playerProjectsSolver = playerEvidence.kind === 'formula'
      && traceDependsOnMetric(playerEvidence.trace, solverMetricId);
    const solverProjectsPlayer = solverEvidence.kind === 'formula'
      && traceDependsOnMetric(solverEvidence.trace, playerMetricId);
    const bothNative = playerEvidence.kind !== 'unexplained'
      && solverEvidence.kind !== 'unexplained'
      && playerEvidence.kind !== 'solver'
      && solverEvidence.kind !== 'solver';
    if (bothNative && !playerProjectsSolver && !solverProjectsPlayer) {
      throw new Error(`Port ${args.portKey} must record how its player value and solver coefficient are related`);
    }
  }
  if (args.temperature) assertEvidence(args.temperature, args.session);
  if (args.display?.unitId) {
    assertDisplayUnit(args.playerValue.exact, args.display.unitId, args.session, args.portKey);
    assertDisplayUnit(args.playerValue.display, args.display.unitId, args.session, args.portKey);
  }
  return Object.freeze({
    portKey: args.portKey,
    direction: args.direction,
    materialId: args.materialId,
    ...(args.itemMaterial ? { itemMaterial: Object.freeze({ ...args.itemMaterial }) } : {}),
    role,
    playerValue: args.playerValue,
    solverCoefficient: args.solverCoefficient,
    ...(args.temperature ? { temperature: args.temperature } : {}),
    display: Object.freeze(args.display ?? { mode: 'coefficient' }),
    contributors: Object.freeze([...(args.contributors ?? [])]),
  });
}

export class ProcessCalculationBundleBuilder {
  private readonly metrics: Record<string, CalculatedQuantity> = {};
  private readonly recipes: CalculationRecipe[] = [];
  private readonly ports: ExplainedPort[] = [];
  private readonly diagnostics: CalculationDiagnostic[] = [];

  constructor(private readonly args: Readonly<{
    providerId: string;
    providerVersion: number;
    fingerprint: string;
    normalizedConfig: unknown;
    session: CalculationSession;
  }>) {
    assertNonEmpty(args.providerId, 'Provider id');
    assertNonEmpty(args.fingerprint, 'Calculation fingerprint');
    if (!Number.isInteger(args.providerVersion) || args.providerVersion < 1) {
      throw new Error('Provider version must be a positive integer');
    }
    if (args.session.providerId !== args.providerId) {
      throw new Error(`Session provider ${args.session.providerId} does not match bundle provider ${args.providerId}`);
    }
  }

  metric(metric: CalculatedQuantity): this {
    assertEvidence(metric, this.args.session);
    if (this.metrics[metric.key]) throw new Error(`Duplicate bundle metric: ${metric.key}`);
    this.metrics[metric.key] = metric;
    return this;
  }

  recipe(
    recipeKey: string,
    label: string,
    ports: readonly ExplainedPort[],
    options: Readonly<{ priority?: number }> = {},
  ): this {
    assertNonEmpty(recipeKey, 'Recipe key');
    assertNonEmpty(label, 'Recipe label');
    if (this.recipes.some((recipe) => recipe.recipeKey === recipeKey)) throw new Error(`Duplicate recipe key: ${recipeKey}`);
    ports.forEach((port) => {
      assertEvidence(port.playerValue, this.args.session);
      assertEvidence(port.solverCoefficient, this.args.session);
    });
    if (options.priority != null && !Number.isFinite(options.priority)) {
      throw new Error(`Recipe ${recipeKey} priority must be finite`);
    }
    this.recipes.push(Object.freeze({
      recipeKey,
      label,
      ports: Object.freeze([...ports]),
      ...(options.priority != null ? { priority: options.priority } : {}),
    }));
    return this;
  }

  visiblePort(port: ExplainedPort): this {
    if (this.ports.some((candidate) => candidate.portKey === port.portKey)) throw new Error(`Duplicate visible port key: ${port.portKey}`);
    assertEvidence(port.playerValue, this.args.session);
    assertEvidence(port.solverCoefficient, this.args.session);
    this.ports.push(port);
    return this;
  }

  diagnostic(diagnostic: CalculationDiagnostic): this {
    assertNonEmpty(diagnostic.code, 'Diagnostic code');
    assertNonEmpty(diagnostic.message, 'Diagnostic message');
    this.diagnostics.push(Object.freeze({ ...diagnostic }));
    return this;
  }

  build(conditions: ProcessCalculationBundle['conditions'] = []): ProcessCalculationBundle {
    for (const evidence of this.args.session.allEvidence()) {
      if (evidence.kind !== 'formula') continue;
      const issues = validateCalculationTrace(evidence.trace, this.args.session.engine);
      if (issues.length > 0) {
        throw new Error(`Formula evidence replay failed for ${evidence.key}: ${issues.join('; ')}`);
      }
    }
    for (const item of conditions) {
      this.args.session.semantics.condition(item.id);
      this.args.session.semantics.source(item.sourceId);
    }
    const recipePortKeys = new Set<string>();
    for (const recipe of this.recipes) {
      for (const port of recipe.ports) {
        const key = `${recipe.recipeKey}/${port.portKey}`;
        if (recipePortKeys.has(key)) throw new Error(`Duplicate recipe port key: ${key}`);
        recipePortKeys.add(key);
      }
    }
    const knownRecipeKeys = new Set(this.recipes.map((recipe) => recipe.recipeKey));
    for (const port of this.ports) {
      for (const contribution of port.contributors) {
        if (!knownRecipeKeys.has(contribution.recipeKey)) {
          throw new Error(`Visible port ${port.portKey} references unknown recipe ${contribution.recipeKey}`);
        }
        assertEvidence(contribution.solverCoefficient, this.args.session);
      }
    }
    return Object.freeze({
      providerId: this.args.providerId,
      providerVersion: this.args.providerVersion,
      fingerprint: this.args.fingerprint,
      normalizedConfig: this.args.normalizedConfig,
      recipes: Object.freeze([...this.recipes]),
      visiblePorts: Object.freeze([...this.ports]),
      metrics: Object.freeze({ ...this.metrics }),
      conditions: Object.freeze([...conditions]),
      diagnostics: Object.freeze([...this.diagnostics]),
      evidence: this.args.session,
    });
  }
}

export function sameCalculationValue(left: CalculationValue, right: CalculationValue): boolean {
  if (quantityValue(left) && quantityValue(right)) return quantitiesNear(left, right);
  return !quantityValue(left) && !quantityValue(right) && left.unitId === right.unitId && left.reason === right.reason;
}
