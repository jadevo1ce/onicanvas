import type { CalculationDocument, CalculationValue, SourceKind, TraceCoverage } from '../core';
import type { EdgeInspectionRef } from '../edgeCertificate';
import type { EdgeSelectionPresentation } from '../edgePresentation';
import type { PlayerCalculationDocument } from '../playerCalculationDocument';

export type EdgeExplanationStatus = 'resolved' | 'partial' | 'missing' | 'stale';

export type EdgeExplanationCoverage = Readonly<{
  level: TraceCoverage['level'];
  mode: TraceCoverage['mode'] | 'none';
  reason?: string;
}>;

/** A replayable document produced by the executable formula runtime. */
export type FormulaEvidenceDocument = Readonly<{
  kind: 'formula';
  provenance: 'native';
  document: CalculationDocument;
  valueLabel: string;
}>;

/** A value defined directly by an authoritative source rather than a formula. */
export type DirectEvidenceDocument = Readonly<{
  kind: 'direct';
  provenance: 'native';
  metricId: string;
  label: string;
  value: CalculationValue;
  valueLabel: string;
  sourceId: string;
  sourceLabel: string;
  sourceKind: SourceKind;
}>;

/**
 * Explicit compatibility representation for the pre-runtime player document.
 * It may contain a useful derivation, but it must never be reported as native
 * replayable evidence.
 */
export type LegacyEvidenceDocument = Readonly<{
  kind: 'legacy';
  provenance: 'adapter';
  document: PlayerCalculationDocument;
  reason: string;
}>;

/** Objective state for a relationship whose evidence cannot currently be read. */
export type UnavailableEvidenceDocument = Readonly<{
  kind: 'unavailable';
  provenance: 'none';
  state: 'missing' | 'stale';
  title: string;
  summary: string;
}>;

export type EvidenceDocument =
  | FormulaEvidenceDocument
  | DirectEvidenceDocument
  | LegacyEvidenceDocument
  | UnavailableEvidenceDocument;

/**
 * The only edge-explanation shape consumed by UI. Resolution failures remain
 * values so the panel can state that an old selection is stale instead of
 * silently manufacturing a formula or mixing two document APIs.
 */
export type ResolvedEdgeExplanation = Readonly<{
  ref: EdgeInspectionRef;
  status: EdgeExplanationStatus;
  coverage: EdgeExplanationCoverage;
  presentation: EdgeSelectionPresentation;
  evidence: EvidenceDocument;
}>;
