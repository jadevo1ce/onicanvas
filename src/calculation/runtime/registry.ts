import type {
  CalculationProvider,
  CalculationProviderId,
  ProcessCalculationBundle,
  ProcessCalculationContext,
} from './types';
import {
  validateCalculationProviderManifest,
  validateNormalizedProviderConfig,
  validateProviderBundleEvidence,
} from './providerPolicy';

export class CalculationProviderRegistry {
  private readonly providers = new Map<CalculationProviderId, CalculationProvider<unknown>>();

  register<Config>(provider: CalculationProvider<Config>): CalculationProvider<Config> {
    if (!provider.id.trim()) throw new Error('Calculation provider id is required');
    if (!Number.isInteger(provider.version) || provider.version < 1) throw new Error(`Invalid provider version: ${provider.id}`);
    validateCalculationProviderManifest(provider.manifest);
    if (this.providers.has(provider.id)) throw new Error(`Duplicate calculation provider: ${provider.id}`);
    this.providers.set(provider.id, provider as CalculationProvider<unknown>);
    return provider;
  }

  get<Config = unknown>(id: CalculationProviderId): CalculationProvider<Config> {
    const provider = this.providers.get(id);
    if (!provider) throw new Error(`Unknown calculation provider: ${id}`);
    return provider as CalculationProvider<Config>;
  }

  has(id: CalculationProviderId): boolean {
    return this.providers.has(id);
  }

  all(): readonly CalculationProvider<unknown>[] {
    return Object.freeze([...this.providers.values()]);
  }

  evaluate<Config>(id: CalculationProviderId, rawContext: ProcessCalculationContext<unknown>): ProcessCalculationBundle {
    const provider = this.get<Config>(id);
    const config = provider.normalize(rawContext.config);
    validateNormalizedProviderConfig(provider, config);
    const bundle = provider.evaluate(Object.freeze({ ...rawContext, config }));
    if (bundle.providerId !== provider.id || bundle.providerVersion !== provider.version) {
      throw new Error(`Provider ${provider.id} returned a bundle with mismatched identity`);
    }
    validateProviderBundleEvidence(provider as CalculationProvider<unknown>, bundle);
    return bundle;
  }

  assertRegistered(ids: Iterable<CalculationProviderId>): void {
    const missing = [...new Set(ids)].filter((id) => !this.providers.has(id));
    if (missing.length > 0) throw new Error(`Unregistered calculation providers: ${missing.join(', ')}`);
  }
}
