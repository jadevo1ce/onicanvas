import type { TraceCoverage } from '../../explain/core';
import { calculationFingerprint, calculationHash } from './fingerprint';
import type { CalculationProvider, NativeCalculationEvidence, ProcessCalculationBundle } from './types';

export type BundleCoverageEvidenceKind = NativeCalculationEvidence['kind'];

export type BundleCoverageSubject =
  | Readonly<{
      kind: 'port';
      portKey: string;
      materialId: string;
      direction: 'input' | 'output';
      valueRole: 'player-value' | 'solver-coefficient' | 'temperature';
    }>
  | Readonly<{
      kind: 'metric';
      metricKey: string;
    }>;

export type BundleCoverageEntry = Readonly<{
  key: string;
  providerId: string;
  providerVersion: number;
  processId: string;
  scenarioId: string;
  subject: BundleCoverageSubject;
  evidenceKind: BundleCoverageEvidenceKind;
  evidenceFingerprint: string;
  level: TraceCoverage['level'];
  mode: TraceCoverage['mode'];
  reasonCode?: string;
  debtOwner?: string;
  debtExpiresAtPhase?: string;
}>;

export type BundleCoverageReport = Readonly<{
  entries: readonly BundleCoverageEntry[];
  total: number;
  full: number;
  partial: number;
  missing: number;
  native: number;
  adapter: number;
  unexplainedKeys: readonly string[];
}>;

export type EvaluatedCoverageScenario = Readonly<{
  processId: string;
  scenarioId: string;
  bundle: ProcessCalculationBundle;
}>;

function coverageOf(evidence: NativeCalculationEvidence): TraceCoverage {
  return evidence.coverage;
}

export function buildBundleCoverageReport(runs: readonly EvaluatedCoverageScenario[]): BundleCoverageReport {
  const seen = new Set<string>();
  const entries: BundleCoverageEntry[] = [];
  const evidenceHashes = new WeakMap<object, string>();
  for (const run of runs) {
    if (!run.processId.trim() || !run.scenarioId.trim()) throw new Error('Coverage scenarios require process and scenario ids');
    const coveredPortQuantityKeys = new Set<string>();
    const coveredPortEvidenceKeys = new Set<string>();
    const addEntry = (
      subjectKey: string,
      subject: BundleCoverageSubject,
      evidenceKey: string,
    ): void => {
      const key = `${run.bundle.providerId}/${run.processId}/${run.scenarioId}/${subjectKey}`;
      if (seen.has(key)) throw new Error(`Duplicate calculation coverage key: ${key}`);
      seen.add(key);
      const evidence = run.bundle.evidence.evidence(evidenceKey);
      const coverage = coverageOf(evidence);
      let evidenceFingerprint = evidenceHashes.get(evidence);
      if (!evidenceFingerprint) {
        evidenceFingerprint = calculationHash(evidence);
        evidenceHashes.set(evidence, evidenceFingerprint);
      }
      entries.push(Object.freeze({
        key,
        providerId: run.bundle.providerId,
        providerVersion: run.bundle.providerVersion,
        processId: run.processId,
        scenarioId: run.scenarioId,
        subject,
        evidenceKind: evidence.kind,
        evidenceFingerprint,
        level: coverage.level,
        mode: coverage.mode,
        ...(evidence.kind === 'unexplained' ? {
          reasonCode: evidence.reasonCode,
          debtOwner: evidence.owner,
          debtExpiresAtPhase: evidence.expiresAtPhase,
        } : {}),
      }));
    };
    for (const port of run.bundle.visiblePorts) {
      const values = [
        ['player-value', port.playerValue] as const,
        ['solver-coefficient', port.solverCoefficient] as const,
        ...(port.temperature ? [['temperature', port.temperature] as const] : []),
      ];
      for (const [valueRole, value] of values) {
        coveredPortQuantityKeys.add(value.key);
        coveredPortEvidenceKeys.add(value.evidenceKey);
        addEntry(
          `port/${port.portKey}/${valueRole}`,
          Object.freeze({
            kind: 'port',
            portKey: port.portKey,
            materialId: port.materialId,
            direction: port.direction,
            valueRole,
          }),
          value.evidenceKey,
        );
      }
    }
    for (const [metricKey, metric] of Object.entries(run.bundle.metrics)) {
      if (coveredPortQuantityKeys.has(metric.key) || coveredPortEvidenceKeys.has(metric.evidenceKey)) continue;
      addEntry(
        `$metric/${encodeURIComponent(metricKey)}`,
        Object.freeze({ kind: 'metric', metricKey }),
        metric.evidenceKey,
      );
    }
  }
  const count = (level: TraceCoverage['level']) => entries.filter((entry) => entry.level === level).length;
  return Object.freeze({
    entries: Object.freeze(entries),
    total: entries.length,
    full: count('full'),
    partial: count('partial'),
    missing: count('missing'),
    native: entries.filter((entry) => entry.mode === 'native').length,
    adapter: entries.filter((entry) => entry.mode === 'adapter').length,
    unexplainedKeys: Object.freeze(entries.filter((entry) => entry.evidenceKind === 'unexplained').map((entry) => entry.key)),
  });
}

export type ProviderCoverageSnapshot = Readonly<{
  providerId: string;
  providerVersion: number;
  fingerprint: string;
  total: number;
  portSubjects: number;
  metricSubjects: number;
  full: number;
  partial: number;
  native: number;
  adapter: number;
  missing: number;
  evidenceKinds: Readonly<Record<BundleCoverageEvidenceKind, number>>;
  unexplainedByReason: Readonly<Record<string, number>>;
}>;

export type BundleCoverageSnapshot = Readonly<{
  schemaVersion: 2;
  fingerprint: string;
  providers: readonly ProviderCoverageSnapshot[];
  providerManifests: readonly Readonly<{
    providerId: string;
    providerVersion: number;
    label: string;
    owner: string;
    maturity: CalculationProvider['manifest']['maturity'];
    evidencePolicy: CalculationProvider['manifest']['evidencePolicy'];
  }>[];
}>;

function stableCoverageRow(entry: BundleCoverageEntry) {
  return Object.freeze({
    key: entry.key,
    providerVersion: entry.providerVersion,
    subject: entry.subject,
    evidenceKind: entry.evidenceKind,
    evidenceFingerprint: entry.evidenceFingerprint,
    level: entry.level,
    mode: entry.mode,
    reasonCode: entry.reasonCode ?? '',
    debtOwner: entry.debtOwner ?? '',
    debtExpiresAtPhase: entry.debtExpiresAtPhase ?? '',
  });
}

/** Compact, reviewable CI baseline without checking in tens of thousands of rows. */
export function buildBundleCoverageSnapshot(
  report: BundleCoverageReport,
  registeredProviders: readonly CalculationProvider<unknown>[] = [],
): BundleCoverageSnapshot {
  const grouped = new Map<string, BundleCoverageEntry[]>();
  for (const entry of report.entries) {
    const rows = grouped.get(entry.providerId) ?? [];
    rows.push(entry);
    grouped.set(entry.providerId, rows);
  }
  const registeredById = new Map<string, CalculationProvider<unknown>>();
  for (const provider of registeredProviders) {
    if (registeredById.has(provider.id)) throw new Error(`Duplicate Provider manifest in coverage snapshot: ${provider.id}`);
    registeredById.set(provider.id, provider);
  }
  const providers = [...grouped.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([providerId, entries]) => {
      const providerVersions = new Set(entries.map((entry) => entry.providerVersion));
      if (providerVersions.size !== 1) {
        throw new Error(`Coverage rows for ${providerId} contain multiple Provider versions`);
      }
      const providerVersion = entries[0].providerVersion;
      const registered = registeredById.get(providerId);
      if (registered && registered.version !== providerVersion) {
        throw new Error(`Coverage rows for ${providerId} use version ${providerVersion}, registered version is ${registered.version}`);
      }
      const unexplainedByReason: Record<string, number> = {};
      const evidenceKinds: Record<BundleCoverageEvidenceKind, number> = {
        direct: 0,
        formula: 0,
        solver: 0,
        unexplained: 0,
      };
      for (const entry of entries) {
        evidenceKinds[entry.evidenceKind] += 1;
        if (entry.evidenceKind !== 'unexplained') continue;
        const reason = entry.reasonCode ?? 'missing-reason';
        unexplainedByReason[reason] = (unexplainedByReason[reason] ?? 0) + 1;
      }
      const stableProviderRows = entries
        .map(stableCoverageRow)
        .sort((left, right) => left.key.localeCompare(right.key));
      return Object.freeze({
        providerId,
        providerVersion,
        fingerprint: calculationHash(stableProviderRows),
        total: entries.length,
        portSubjects: entries.filter((entry) => entry.subject.kind === 'port').length,
        metricSubjects: entries.filter((entry) => entry.subject.kind === 'metric').length,
        full: entries.filter((entry) => entry.level === 'full').length,
        partial: entries.filter((entry) => entry.level === 'partial').length,
        native: entries.filter((entry) => entry.mode === 'native').length,
        adapter: entries.filter((entry) => entry.mode === 'adapter').length,
        missing: entries.filter((entry) => entry.level === 'missing').length,
        evidenceKinds: Object.freeze(evidenceKinds),
        unexplainedByReason: Object.freeze(Object.fromEntries(
          Object.entries(unexplainedByReason).sort(([left], [right]) => left.localeCompare(right)),
        )),
      });
    });
  const stableRows = report.entries
    .map(stableCoverageRow)
    .sort((left, right) => left.key.localeCompare(right.key));
  const providerManifests = registeredProviders
    .map((provider) => Object.freeze({
      providerId: provider.id,
      providerVersion: provider.version,
      label: provider.manifest.label,
      owner: provider.manifest.owner,
      maturity: provider.manifest.maturity,
      evidencePolicy: provider.manifest.evidencePolicy,
    }))
    .sort((left, right) => left.providerId.localeCompare(right.providerId));
  return Object.freeze({
    schemaVersion: 2,
    fingerprint: calculationHash({ stableRows, providerManifests }),
    providers: Object.freeze(providers),
    providerManifests: Object.freeze(providerManifests),
  });
}

export function sameBundleCoverageSnapshot(
  left: BundleCoverageSnapshot,
  right: BundleCoverageSnapshot,
): boolean {
  return calculationFingerprint(left) === calculationFingerprint(right);
}

export type CoverageRegression = Readonly<{
  key: string;
  kind: 'new-unexplained' | 'native-degraded' | 'entry-removed';
}>;

/** Stable-key gate: percentages cannot hide a regression in a small model family. */
export function compareBundleCoverage(
  baseline: BundleCoverageReport,
  current: BundleCoverageReport,
): readonly CoverageRegression[] {
  const before = new Map(baseline.entries.map((entry) => [entry.key, entry]));
  const after = new Map(current.entries.map((entry) => [entry.key, entry]));
  const issues: CoverageRegression[] = [];
  for (const [key, entry] of after) {
    const previous = before.get(key);
    if (!previous && (entry.evidenceKind === 'unexplained' || entry.level !== 'full')) {
      issues.push(Object.freeze({ key, kind: 'new-unexplained' }));
    } else if (previous?.level === 'full' && previous.mode === 'native'
      && (entry.level !== 'full' || entry.mode !== 'native')) {
      issues.push(Object.freeze({ key, kind: 'native-degraded' }));
    }
  }
  for (const key of before.keys()) {
    if (!after.has(key)) issues.push(Object.freeze({ key, kind: 'entry-removed' }));
  }
  return Object.freeze(issues);
}
