import type {
  CalculatedQuantity,
  EdgeEvidenceRef,
  ExplainedPort,
  NativeCalculationEvidence,
  ProcessCalculationBundle,
} from './types';

export type PortEvidenceResolution =
  | Readonly<{
      ok: true;
      port: ExplainedPort;
      value: CalculatedQuantity;
      evidence: NativeCalculationEvidence;
    }>
  | Readonly<{
      ok: false;
      state: 'stale' | 'missing';
      reason: 'provider-mismatch' | 'version-mismatch' | 'port-not-found' | 'evidence-not-found';
    }>;

export function edgeEvidenceRef(args: Omit<EdgeEvidenceRef, 'schemaVersion'>): EdgeEvidenceRef {
  if (!args.nodeId.trim() || !args.providerId.trim() || !args.portKey.trim()) {
    throw new Error('Edge evidence references require node, provider and port keys');
  }
  if (!Number.isInteger(args.providerVersion) || args.providerVersion < 1) {
    throw new Error('Edge evidence provider version must be a positive integer');
  }
  return Object.freeze({
    schemaVersion: 1,
    nodeId: args.nodeId,
    providerId: args.providerId,
    providerVersion: args.providerVersion,
    portKey: args.portKey,
    ...(args.groupPath ? { groupPath: Object.freeze([...args.groupPath]) } : {}),
  });
}

export function resolvePortEvidence(
  bundle: ProcessCalculationBundle,
  ref: EdgeEvidenceRef,
): PortEvidenceResolution {
  if (bundle.providerId !== ref.providerId) {
    return Object.freeze({ ok: false, state: 'stale', reason: 'provider-mismatch' });
  }
  if (bundle.providerVersion !== ref.providerVersion) {
    return Object.freeze({ ok: false, state: 'stale', reason: 'version-mismatch' });
  }
  const port = bundle.visiblePorts.find((candidate) => candidate.portKey === ref.portKey);
  if (!port) return Object.freeze({ ok: false, state: 'stale', reason: 'port-not-found' });
  try {
    return Object.freeze({
      ok: true,
      port,
      value: port.playerValue,
      evidence: bundle.evidence.evidence(port.playerValue.evidenceKey),
    });
  } catch {
    return Object.freeze({ ok: false, state: 'missing', reason: 'evidence-not-found' });
  }
}
