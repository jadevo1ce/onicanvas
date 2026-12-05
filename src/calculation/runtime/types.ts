import type { ItemMaterialBinding } from '../../types';
import type {
  CalculationDocument,
  CalculationTrace,
  CalculationValue,
  ConditionBinding,
  Quantity,
  SourceKind,
  TraceCoverage,
} from '../../explain/core';

export type CalculationProviderId = string;
export type PortKey = string;
export type RecipeKey = string;
export type EvidenceKey = string;

export type DirectCalculationEvidence = Readonly<{
  kind: 'direct';
  key: EvidenceKey;
  metricId: string;
  label: string;
  exact: CalculationValue;
  display: CalculationValue;
  sourceId: string;
  sourceLabel: string;
  sourceKind: SourceKind;
  coverage: TraceCoverage;
}>;

export type FormulaCalculationEvidence = Readonly<{
  kind: 'formula';
  key: EvidenceKey;
  trace: CalculationTrace;
  coverage: TraceCoverage;
}>;

export type SolverEvidenceRef = Readonly<{
  runKey: string;
  metricKey: string;
}>;

export type SolverCalculationEvidence = Readonly<{
  kind: 'solver';
  key: EvidenceKey;
  exact: CalculationValue;
  display: CalculationValue;
  ref: SolverEvidenceRef;
  coverage: TraceCoverage;
}>;

export type UnexplainedCalculationEvidence = Readonly<{
  kind: 'unexplained';
  key: EvidenceKey;
  exact: CalculationValue;
  display: CalculationValue;
  reasonCode: string;
  reasonLabel: string;
  owner: string;
  expiresAtPhase: string;
  coverage: TraceCoverage;
}>;

export type NativeCalculationEvidence =
  | DirectCalculationEvidence
  | FormulaCalculationEvidence
  | SolverCalculationEvidence
  | UnexplainedCalculationEvidence;

/** A numeric result and the mandatory evidence that produced it. */
export type CalculatedQuantity = Readonly<{
  key: string;
  exact: CalculationValue;
  display: CalculationValue;
  evidenceKey: EvidenceKey;
}>;

export interface CalculationEvidenceProjector {
  evidence(key: EvidenceKey): NativeCalculationEvidence;
  allEvidence(): readonly NativeCalculationEvidence[];
  projectFormula(key: EvidenceKey): CalculationDocument | undefined;
  /** Optional source lookup for replay; absent provenance is not proof. */
  sourceKind?(sourceId: string): SourceKind | undefined;
}

export type EdgeMetricMode =
  | 'coefficient'
  | 'normalized-ratio'
  | 'solved-total'
  | 'solved-range'
  | 'relation'
  | 'fold-boundary';

export type EdgeDisplayPolicy = Readonly<{
  mode: EdgeMetricMode;
  unitId?: string;
  digits?: number;
}>;

export type ExplainedPortRole = 'material' | 'heat' | 'maintenance' | 'service';

export type PortContribution = Readonly<{
  recipeKey: RecipeKey;
  solverCoefficient: CalculatedQuantity;
}>;

/**
 * Stable semantic port. `playerValue` is what the edge explains, while
 * `solverCoefficient` is the canonical coefficient consumed by the solver.
 */
export type ExplainedPort = Readonly<{
  portKey: PortKey;
  direction: 'input' | 'output';
  materialId: string;
  itemMaterial?: ItemMaterialBinding;
  role: ExplainedPortRole;
  playerValue: CalculatedQuantity;
  solverCoefficient: CalculatedQuantity;
  temperature?: CalculatedQuantity;
  display: EdgeDisplayPolicy;
  contributors: readonly PortContribution[];
}>;

export type CalculationRecipe = Readonly<{
  recipeKey: RecipeKey;
  label: string;
  ports: readonly ExplainedPort[];
  /** Solver overflow priority for alternative recipes of the same process. */
  priority?: number;
}>;

export type CalculationDiagnostic = Readonly<{
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  evidenceKey?: EvidenceKey;
}>;

export type ProcessIdentity = Readonly<{
  processId: string;
  kind: string;
  entityId: string;
  entityName: string;
  unitLabel: string;
  scaleBasis?: 'service-visits-per-cycle';
}>;

export type ProcessCalculationContext<Config = unknown> = Readonly<{
  identity: ProcessIdentity;
  config: Config;
  gameDataVersion: string;
  activeRecipeIds: readonly string[];
  graphContext?: Readonly<Record<string, unknown>>;
}>;

export type ProviderScenario<Config = unknown> = Readonly<{
  scenarioId: string;
  label: string;
  config: Config;
  activeRecipeIds?: readonly string[];
  graphContext?: Readonly<Record<string, unknown>>;
}>;

export type ProviderCapabilityVisibility = 'recommended' | 'advanced' | 'hidden';

/**
 * One public port that a capability intentionally exposes for material
 * discovery. The compiler resolves this selector against the evaluated
 * witness bundle; a selector must match exactly one visible port.
 */
export type ProviderCapabilityPortSelector = Readonly<{
  direction: 'input' | 'output';
  materialId: string;
  portKey?: string;
}>;

/**
 * A reviewed, placeable topology variant. Unlike `ProviderScenario`, which is
 * optimized for calculation coverage, a capability is a product contract:
 * it carries the exact witness config needed to make its public ports real.
 */
export type ProviderCapability<Config = unknown> = Readonly<{
  capabilityId: string;
  label: string;
  visibility: ProviderCapabilityVisibility;
  /** This capability may be resolved against and minimally applied to an existing root process node. */
  existingTarget?: boolean;
  config: Config;
  expose: readonly ProviderCapabilityPortSelector[];
  activeRecipeIds?: readonly string[];
  graphContext?: Readonly<Record<string, unknown>>;
}>;

export type ProviderCapabilityTargetResolution<Config = unknown> =
  | Readonly<{
      kind: 'available' | 'already-active';
      capability: ProviderCapability<Config>;
    }>
  | Readonly<{
      kind: 'conflict' | 'incompatible';
      reason: string;
    }>;

export type ProviderEvidencePolicy =
  | Readonly<{ mode: 'native-only' }>
  | Readonly<{
      mode: 'tracked-debt';
      expiresAtPhase: string;
      allowedReasonCodes: readonly string[];
    }>;

/** Reviewable ownership and evidence contract for one calculation domain. */
export type CalculationProviderManifest = Readonly<{
  label: string;
  owner: string;
  maturity: 'native' | 'partial';
  evidencePolicy: ProviderEvidencePolicy;
}>;

export type ProcessCalculationBundle = Readonly<{
  providerId: CalculationProviderId;
  providerVersion: number;
  fingerprint: string;
  normalizedConfig: unknown;
  recipes: readonly CalculationRecipe[];
  visiblePorts: readonly ExplainedPort[];
  metrics: Readonly<Record<string, CalculatedQuantity>>;
  conditions: readonly ConditionBinding[];
  diagnostics: readonly CalculationDiagnostic[];
  evidence: CalculationEvidenceProjector;
}>;

export interface CalculationProvider<Config = unknown> {
  readonly id: CalculationProviderId;
  readonly version: number;
  readonly manifest: CalculationProviderManifest;
  normalize(rawConfig: unknown): Config;
  evaluate(context: ProcessCalculationContext<Config>): ProcessCalculationBundle;
  scenarios(identity: ProcessIdentity, baseConfig?: unknown): readonly ProviderScenario<Config>[];
  capabilities?(
    identity: ProcessIdentity,
    baseConfig?: unknown,
  ): readonly ProviderCapability<unknown>[];
  /**
   * Resolve one reviewed capability against a concrete existing node. The
   * returned witness must preserve unrelated current settings; the canvas will
   * verify its exposed Provider port before committing the mutation.
   */
  resolveCapabilityTarget?(
    identity: ProcessIdentity,
    capabilityId: string,
    baseConfig?: unknown,
  ): ProviderCapabilityTargetResolution<unknown>;
}

/** Persisted pointer. Traces and calculated values are intentionally absent. */
export type EdgeEvidenceRef = Readonly<{
  schemaVersion: 1;
  nodeId: string;
  providerId: CalculationProviderId;
  providerVersion: number;
  portKey: PortKey;
  groupPath?: readonly string[];
}>;

export const quantityValue = (value: CalculationValue): value is Quantity => value.kind === 'quantity';
