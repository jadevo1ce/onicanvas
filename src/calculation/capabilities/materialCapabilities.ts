import { processes, type Process } from '../../data/processes';
import { ROCKET_OXIDIZER_EFFICIENCIES, rocketEngineById } from '../../data/rocketCatalog';
import { rocketEngineModelById } from '../../data/rocketEngineModels';
import { rocketEngineIdFromProcessId } from '../../data/rocketIdentity';
import {
  builtInCalculationProviders,
  builtInCalculationRuntime,
} from '../providers/registry';
import { catalogProviderConfig, processIdentity } from '../providers/processConfig';
import type {
  ExplainedPort,
  ProcessIdentity,
  ProcessCalculationContext,
  ProviderCapability,
  ProviderCapabilityVisibility,
} from '../runtime';
import type { ProcessNodeData } from '../../types';

export type MaterialCapabilityDirection = 'input' | 'output';

/**
 * Reviewed exclusions from generic material-side placement, not calculation coverage.
 * Rockets are created through their assembly category: no bare fuel candidate can
 * promise a valid stack, while each engine exposes a valid starter craft for its travel output.
 * Enumerating the supported port identities ensures a future cargo/energy output must
 * receive its own discovery decision instead of inheriting a blanket Provider bypass.
 */
export function materialDiscoveryExclusionReason(port: Readonly<{
  providerId: string; processId: string; entityId: string;
  direction: MaterialCapabilityDirection; materialId: string;
}>): string | undefined {
  const engineId = rocketEngineIdFromProcessId(port.processId);
  if (!engineId || rocketEngineModelById.get(engineId)?.providerId !== port.providerId) return undefined;
  const engine = engineId ? rocketEngineById.get(engineId) : undefined;
  if (!engine || engine.id !== port.entityId) return undefined;
  if (port.direction === 'input' && (
    port.materialId === engine.fuelId
    || port.materialId === 'OrbitalResearchDatabank'
    || (engine.requiresOxidizer && Object.hasOwn(ROCKET_OXIDIZER_EFFICIENCIES, port.materialId))
  )) {
    return '火箭推进资源通过独立火箭类别组装后接入，不从物质面板放置未组装的火箭';
  }
  return undefined;
}

export type MaterialCapabilityPort = Readonly<{
  materialId: string;
  direction: MaterialCapabilityDirection;
  portKey: string;
  itemMaterial?: ExplainedPort['itemMaterial'];
  rate?: number;
}>;

/**
 * Data-only command produced by the calculation layer and consumed by the
 * canvas store. It keeps discovery, placement, and evidence on the same
 * provider config and semantic port.
 */
export type MaterialPlacementIntent = Readonly<{
  intentId: string;
  process: Process;
  providerId: string;
  capabilityId: string;
  label: string;
  visibility: ProviderCapabilityVisibility;
  supportsExistingTarget: boolean;
  providerConfig: unknown;
  activeRecipeIds: readonly string[];
  graphContext?: Readonly<Record<string, unknown>>;
  anchor: MaterialCapabilityPort;
  inputs: readonly MaterialCapabilityPort[];
  outputs: readonly MaterialCapabilityPort[];
}>;

function placementRate(port: ExplainedPort): number | undefined {
  const value = port.solverCoefficient.exact;
  return value.kind === 'quantity' && value.unit.id === 'g/second/process'
    ? value.value
    : undefined;
}

function capabilityPort(port: ExplainedPort): MaterialCapabilityPort {
  const rate = placementRate(port);
  return Object.freeze({
    materialId: port.materialId,
    direction: port.direction,
    portKey: port.portKey,
    ...(port.itemMaterial
      ? { itemMaterial: Object.freeze({ ...port.itemMaterial }) }
      : {}),
    ...(rate == null ? {} : { rate }),
  });
}

/**
 * An unlocked multi-material node deliberately accepts every concrete
 * capability binding: placement will let the producing port lock the material
 * node. Once the node is locked, however, a capability carrying a concrete
 * primary element must match it exactly.
 */
export function materialCapabilityPortMatchesItemMaterial(
  port: Pick<MaterialCapabilityPort, 'itemMaterial'>,
  effectiveItemMaterial?: ExplainedPort['itemMaterial'],
): boolean {
  return port.itemMaterial == null
    || effectiveItemMaterial == null
    || port.itemMaterial.primaryElementId === effectiveItemMaterial.primaryElementId;
}

type CapabilityDescriptor = Readonly<{
  process: Process;
  providerId: string;
  identity: ProcessIdentity;
  capability: ProviderCapability<unknown>;
  selectorOrdinals: readonly number[];
}>;

type MaterialCapabilityCatalog = Readonly<{
  routes: ReadonlyMap<string, readonly CapabilityDescriptor[]>;
}>;

type CompiledIntent = Readonly<{
  key: string;
  ordinal: number;
  intent: MaterialPlacementIntent;
}>;

const EMPTY_INTENTS: readonly MaterialPlacementIntent[] = Object.freeze([]);

function capabilityIntentId(
  process: Process,
  capability: ProviderCapability<unknown>,
  selectorIndex: number,
): string {
  const selector = capability.expose[selectorIndex];
  return [
    process.id,
    capability.capabilityId,
    selector.direction,
    selector.materialId,
    selectorIndex,
  ].join('::');
}

function assertPlacementContextSupported(
  process: Process,
  capability: ProviderCapability<unknown>,
): void {
  const activeRecipeIds = capability.activeRecipeIds;
  const usesDefaultRecipe = activeRecipeIds == null
    || (activeRecipeIds.length === 1 && activeRecipeIds[0] === process.id);
  if (!usesDefaultRecipe) {
    throw new Error(
      `Placement capability ${process.id}/${capability.capabilityId} declares non-default `
      + `activeRecipeIds (${activeRecipeIds.join(', ')}), but material placement adapters `
      + 'do not apply active recipe context yet',
    );
  }
  if (capability.graphContext != null) {
    throw new Error(
      `Placement capability ${process.id}/${capability.capabilityId} declares graphContext, `
      + 'but material placement adapters do not apply graph context yet',
    );
  }
}

/**
 * Builds only the declaration routing table. Provider bundles stay unevaluated
 * until one of their exposed material buckets is requested.
 */
function buildMaterialCapabilityCatalog(): MaterialCapabilityCatalog {
  const mutableRoutes = new Map<string, CapabilityDescriptor[]>();
  const seenIntentIds = new Set<string>();
  let selectorOrdinal = 0;

  for (const process of processes) {
    if (process.canvasMode === 'driver') continue;
    const provider = builtInCalculationProviders.get(process.calculation.providerId);
    if (!provider.capabilities) continue;
    const identity = processIdentity(process);
    const baseConfig = catalogProviderConfig(process);
    const capabilities = provider.capabilities(identity, baseConfig);

    for (const capability of capabilities) {
      if (capability.visibility === 'hidden') continue;
      assertPlacementContextSupported(process, capability);
      const selectorOrdinals = capability.expose.map(() => selectorOrdinal++);
      const descriptor: CapabilityDescriptor = Object.freeze({
        process,
        providerId: process.calculation.providerId,
        identity,
        capability,
        selectorOrdinals: Object.freeze(selectorOrdinals),
      });

      capability.expose.forEach((selector, selectorIndex) => {
        const intentId = capabilityIntentId(process, capability, selectorIndex);
        if (seenIntentIds.has(intentId)) {
          throw new Error(`Duplicate material placement intent: ${intentId}`);
        }
        seenIntentIds.add(intentId);
        const key = `${selector.direction}:${selector.materialId}`;
        const list = mutableRoutes.get(key) ?? [];
        if (!list.includes(descriptor)) list.push(descriptor);
        mutableRoutes.set(key, list);
      });
    }
  }

  return Object.freeze({
    routes: new Map([...mutableRoutes.entries()].map(([key, descriptors]) => [
      key,
      Object.freeze(descriptors),
    ])),
  });
}

function compileCapabilityDescriptor(descriptor: CapabilityDescriptor): readonly CompiledIntent[] {
  const { process, providerId, identity, capability, selectorOrdinals } = descriptor;
  const activeRecipeIds = capability.activeRecipeIds ?? [process.id];
  const context: ProcessCalculationContext<unknown> = Object.freeze({
    identity,
    config: capability.config,
    gameDataVersion: 'builtin',
    activeRecipeIds,
  });
  const bundle = builtInCalculationRuntime.evaluate(providerId, context);
  const inputs = Object.freeze(bundle.visiblePorts
    .filter((port) => port.direction === 'input')
    .map(capabilityPort));
  const outputs = Object.freeze(bundle.visiblePorts
    .filter((port) => port.direction === 'output')
    .map(capabilityPort));

  // Validate every selector before publishing any intent, so a malformed
  // capability can never leave partially populated material buckets.
  const compiled = capability.expose.map((selector, selectorIndex): CompiledIntent => {
    const matches = bundle.visiblePorts.filter((port) => (
      port.direction === selector.direction
      && port.materialId === selector.materialId
      && (selector.portKey == null || port.portKey === selector.portKey)
    ));
    if (matches.length !== 1) {
      throw new Error(
        `Placement capability ${process.id}/${capability.capabilityId} selector `
        + `${selector.direction}/${selector.materialId} matched ${matches.length} visible ports`,
      );
    }
    const intent: MaterialPlacementIntent = Object.freeze({
      intentId: capabilityIntentId(process, capability, selectorIndex),
      process,
      providerId,
      capabilityId: capability.capabilityId,
      label: capability.label,
      visibility: capability.visibility,
      supportsExistingTarget: capability.existingTarget === true,
      providerConfig: bundle.normalizedConfig,
      activeRecipeIds: Object.freeze([...activeRecipeIds]),
      anchor: capabilityPort(matches[0]),
      inputs,
      outputs,
    });
    return Object.freeze({
      key: `${selector.direction}:${selector.materialId}`,
      ordinal: selectorOrdinals[selectorIndex],
      intent,
    });
  });
  return Object.freeze(compiled);
}

export type MaterialCapabilityTargetState =
  | Readonly<{ kind: 'available' | 'already-active'; intent: MaterialPlacementIntent }>
  | Readonly<{ kind: 'conflict' | 'incompatible'; reason: string }>;

function compileTargetIntent(
  source: MaterialPlacementIntent,
  process: Process,
  capability: ProviderCapability<unknown>,
): MaterialPlacementIntent {
  assertPlacementContextSupported(process, capability);
  const providerId = process.calculation.providerId;
  const identity = processIdentity(process);
  const activeRecipeIds = capability.activeRecipeIds ?? [process.id];
  const bundle = builtInCalculationRuntime.evaluate(providerId, Object.freeze({
    identity,
    config: capability.config,
    gameDataVersion: 'builtin',
    activeRecipeIds,
    ...(capability.graphContext ? { graphContext: capability.graphContext } : {}),
  }));
  const selectors = capability.expose.filter((selector) => (
    selector.direction === source.anchor.direction
    && selector.materialId === source.anchor.materialId
  ));
  const matches = selectors.flatMap((selector) => bundle.visiblePorts.filter((port) => (
    port.direction === selector.direction
    && port.materialId === selector.materialId
    && (selector.portKey == null || port.portKey === selector.portKey)
  )));
  const uniqueMatches = [...new Map(matches.map((port) => [port.portKey, port])).values()];
  if (uniqueMatches.length !== 1) {
    throw new Error(
      `Existing-target capability ${process.id}/${capability.capabilityId} matched `
      + `${uniqueMatches.length} ${source.anchor.direction}/${source.anchor.materialId} ports`,
    );
  }
  const inputs = Object.freeze(bundle.visiblePorts
    .filter((port) => port.direction === 'input')
    .map(capabilityPort));
  const outputs = Object.freeze(bundle.visiblePorts
    .filter((port) => port.direction === 'output')
    .map(capabilityPort));
  return Object.freeze({
    intentId: `${source.intentId}::target::${process.id}`,
    process,
    providerId,
    capabilityId: capability.capabilityId,
    label: capability.label,
    visibility: capability.visibility,
    supportsExistingTarget: capability.existingTarget === true,
    providerConfig: bundle.normalizedConfig,
    activeRecipeIds: Object.freeze([...activeRecipeIds]),
    ...(capability.graphContext ? { graphContext: capability.graphContext } : {}),
    anchor: capabilityPort(uniqueMatches[0]),
    inputs,
    outputs,
  });
}

/** Resolve a discovery intent against one concrete existing process node. */
export function materialCapabilityTargetState(
  source: MaterialPlacementIntent,
  process: Process,
  data: ProcessNodeData,
): MaterialCapabilityTargetState {
  if (!source.supportsExistingTarget) {
    return Object.freeze({ kind: 'incompatible', reason: '这个能力只支持新建已配置驱动' });
  }
  if (process.calculation.providerId !== source.providerId) {
    return Object.freeze({ kind: 'incompatible', reason: '目标驱动由不同的计算 Provider 管理' });
  }
  const provider = builtInCalculationProviders.get(process.calculation.providerId);
  if (!provider.resolveCapabilityTarget) {
    return Object.freeze({ kind: 'incompatible', reason: '这个 Provider 尚未支持把能力应用到已有驱动' });
  }
  const resolution = provider.resolveCapabilityTarget(
    processIdentity(process),
    source.capabilityId,
    catalogProviderConfig(process, data),
  );
  if (!('capability' in resolution)) return resolution;
  if (
    resolution.capability.capabilityId !== source.capabilityId
    || resolution.capability.existingTarget !== true
  ) {
    return Object.freeze({ kind: 'incompatible', reason: 'Provider 返回了不匹配的已有节点能力' });
  }
  try {
    return Object.freeze({
      kind: resolution.kind,
      intent: compileTargetIntent(source, process, resolution.capability),
    });
  } catch (error) {
    return Object.freeze({
      kind: 'incompatible',
      reason: `Provider 能力端口无效：${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

let cachedCatalog: MaterialCapabilityCatalog | undefined;
let compiledByDescriptor = new Map<CapabilityDescriptor, readonly CompiledIntent[]>();
let pendingBucketEntries = new Map<string, CompiledIntent[]>();
let completedBuckets = new Map<string, readonly MaterialPlacementIntent[]>();

export function materialPlacementIntents(
  materialId: string,
  direction: MaterialCapabilityDirection,
): readonly MaterialPlacementIntent[] {
  const key = `${direction}:${materialId}`;
  const completed = completedBuckets.get(key);
  if (completed) return completed;

  cachedCatalog ??= buildMaterialCapabilityCatalog();
  const descriptors = cachedCatalog.routes.get(key) ?? [];
  for (const descriptor of descriptors) {
    let compiled = compiledByDescriptor.get(descriptor);
    if (!compiled) {
      compiled = compileCapabilityDescriptor(descriptor);
      compiledByDescriptor.set(descriptor, compiled);
      for (const entry of compiled) {
        const bucket = pendingBucketEntries.get(entry.key) ?? [];
        bucket.push(entry);
        pendingBucketEntries.set(entry.key, bucket);
      }
    }
  }

  const intents = Object.freeze(
    [...(pendingBucketEntries.get(key) ?? [])]
      .sort((left, right) => left.ordinal - right.ordinal)
      .map((entry) => entry.intent),
  );
  completedBuckets.set(key, intents);
  pendingBucketEntries.delete(key);
  return intents.length > 0 ? intents : EMPTY_INTENTS;
}

/** Test-only invalidation for provider/catalog checks that replace fixtures. */
export function clearMaterialCapabilityIndexForChecks(): void {
  cachedCatalog = undefined;
  compiledByDescriptor = new Map();
  pendingBucketEntries = new Map();
  completedBuckets = new Map();
}
