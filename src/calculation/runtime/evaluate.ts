import { calculationFingerprint } from './fingerprint';
import { validateNormalizedProviderConfig, validateProviderBundleEvidence } from './providerPolicy';
import type { CalculationProviderRegistry } from './registry';
import type {
  CalculationProvider,
  CalculationProviderId,
  ProcessCalculationBundle,
  ProcessCalculationContext,
} from './types';

export class CalculationRuntime {
  private readonly bundles = new Map<string, ProcessCalculationBundle>();

  constructor(readonly providers: CalculationProviderRegistry) {}

  evaluate(providerId: CalculationProviderId, rawContext: ProcessCalculationContext<unknown>): ProcessCalculationBundle {
    const provider = this.providers.get(providerId);
    const config = provider.normalize(rawContext.config);
    validateNormalizedProviderConfig(provider, config);
    const cacheKey = calculationFingerprint({
      providerId,
      providerVersion: provider.version,
      identity: rawContext.identity,
      config,
      gameDataVersion: rawContext.gameDataVersion,
      activeRecipeIds: rawContext.activeRecipeIds,
      graphContext: rawContext.graphContext,
    });
    const cached = this.bundles.get(cacheKey);
    if (cached) return cached;
    const bundle = provider.evaluate(Object.freeze({ ...rawContext, config }));
    if (bundle.providerId !== provider.id || bundle.providerVersion !== provider.version) {
      throw new Error(`Provider ${provider.id} returned a bundle with mismatched identity`);
    }
    validateProviderBundleEvidence(provider as CalculationProvider<unknown>, bundle);
    this.bundles.set(cacheKey, bundle);
    return bundle;
  }

  clear(): void {
    this.bundles.clear();
  }

  get size(): number {
    return this.bundles.size;
  }
}
