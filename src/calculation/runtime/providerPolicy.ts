import type {
  CalculationProvider,
  CalculationProviderManifest,
  NativeCalculationEvidence,
  ProcessCalculationBundle,
} from './types';
import { calculationFingerprint } from './fingerprint';

function required(value: string, label: string): void {
  if (!value.trim()) throw new Error(`${label} is required`);
}

/** Fails registration when ownership and debt policy contradict maturity. */
export function validateCalculationProviderManifest(manifest: CalculationProviderManifest): void {
  required(manifest.label, 'Calculation provider manifest label');
  required(manifest.owner, 'Calculation provider manifest owner');
  const expectedMode = manifest.maturity === 'native'
    ? 'native-only'
    : 'tracked-debt';
  if (manifest.evidencePolicy.mode !== expectedMode) {
    throw new Error(`Provider maturity ${manifest.maturity} requires ${expectedMode} evidence policy`);
  }
  if (manifest.evidencePolicy.mode === 'native-only') return;
  required(manifest.evidencePolicy.expiresAtPhase, 'Calculation provider debt expiry');
  if (manifest.evidencePolicy.allowedReasonCodes.length === 0) {
    throw new Error('Tracked calculation debt requires at least one allowed reason code');
  }
  const codes = manifest.evidencePolicy.allowedReasonCodes;
  for (const code of codes) required(code, 'Calculation provider debt reason code');
  if (new Set(codes).size !== codes.length) throw new Error('Duplicate calculation provider debt reason code');
}

function validateDebt(
  provider: CalculationProvider<unknown>,
  evidence: Extract<NativeCalculationEvidence, { kind: 'unexplained' }>,
): void {
  const policy = provider.manifest.evidencePolicy;
  if (policy.mode === 'native-only') {
    throw new Error(`Native-only provider ${provider.id} emitted unexplained evidence: ${evidence.reasonCode}`);
  }
  if (!policy.allowedReasonCodes.includes(evidence.reasonCode)) {
    throw new Error(`Provider ${provider.id} emitted unregistered debt reason: ${evidence.reasonCode}`);
  }
  if (evidence.owner !== provider.manifest.owner) {
    throw new Error(`Provider ${provider.id} debt owner mismatch: ${evidence.owner}`);
  }
  if (evidence.expiresAtPhase !== policy.expiresAtPhase) {
    throw new Error(`Provider ${provider.id} debt expiry mismatch: ${evidence.expiresAtPhase}`);
  }
}

/** Every evaluation is checked, so new formulas cannot bypass review metadata. */
export function validateProviderBundleEvidence(
  provider: CalculationProvider<unknown>,
  bundle: ProcessCalculationBundle,
): void {
  const evidence = bundle.evidence.allEvidence();
  for (const item of evidence) {
    if (item.kind === 'unexplained') {
      validateDebt(provider, item);
      continue;
    }
    if (item.coverage.mode !== 'native' || item.coverage.level === 'missing') {
      throw new Error(`Provider ${provider.id} emitted native evidence with invalid coverage: ${item.coverage.level}/${item.coverage.mode}`);
    }
  }
}

/** Normalization must be idempotent so scenarios and persisted configs share one cache identity. */
export function validateNormalizedProviderConfig<Config>(
  provider: CalculationProvider<Config>,
  normalizedConfig: Config,
): void {
  const normalizedAgain = provider.normalize(normalizedConfig);
  if (calculationFingerprint(normalizedConfig) !== calculationFingerprint(normalizedAgain)) {
    throw new Error(`Provider ${provider.id} normalize() is not idempotent`);
  }
}
