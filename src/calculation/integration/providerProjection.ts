import type { ItemMaterialBinding, ProcessNodeData } from '../../types';
import { evaluateProcessNodeCalculations } from '../providers/registry';
import type { ExplainedPort, ProcessCalculationBundle } from '../runtime';
import { assertCanonicalRocketTravelRate } from '../providers/playerFlow';

export type ProviderMaterialPortProjection = Readonly<{
  bundle: ProcessCalculationBundle;
  port: ExplainedPort;
  rate: number;
}>;

function sameItemMaterial(
  left: ItemMaterialBinding | undefined,
  right: ItemMaterialBinding | undefined,
): boolean {
  if (!left || !right) return true;
  return left.primaryElementId === right.primaryElementId;
}

/** Exact native coefficients that are safe to project into canvas/solver ports. */
export function projectProcessNodeProviderPorts(
  nodeData: ProcessNodeData,
): readonly ProviderMaterialPortProjection[] {
  const projections: ProviderMaterialPortProjection[] = [];
  const seen = new Set<string>();
  for (const evaluated of evaluateProcessNodeCalculations(nodeData)) {
    for (const port of evaluated.bundle.visiblePorts) {
      const value = port.solverCoefficient.exact;
      if (value.kind !== 'quantity') continue;
      assertCanonicalRocketTravelRate(port.materialId, value);
      const evidence = evaluated.bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
      if (evidence.kind === 'unexplained'
        || evidence.coverage.mode !== 'native'
        || evidence.coverage.level === 'missing') continue;
      const key = `${evaluated.bundle.providerId}@${evaluated.bundle.providerVersion}/${port.portKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      projections.push(Object.freeze({ bundle: evaluated.bundle, port, rate: value.value }));
    }
  }
  return Object.freeze(projections);
}

export type ProjectableDesiredPort = Readonly<{
  materialId: string;
  rate: number;
  dir: 'in' | 'out';
  itemMaterial?: ItemMaterialBinding;
}>;

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

/**
 * Keeps the existing port topology/metadata but replaces every unambiguous
 * coefficient with the value carried by its native Provider Bundle.
 */
export function projectDesiredPortRatesFromProvider<T extends ProjectableDesiredPort>(
  desired: ReadonlyMap<string, T>,
  nodeData: ProcessNodeData,
): Map<string, T> {
  let providerPorts: readonly ProviderMaterialPortProjection[];
  try {
    providerPorts = projectProcessNodeProviderPorts(nodeData);
  } catch {
    // Intermediate UI states may be incomplete. The existing desired topology
    // stays visible and will be rebound once the Provider can normalize it.
    return new Map(desired);
  }
  const projected = new Map<string, T>();
  for (const [key, port] of desired) {
    const candidates = providerPorts.filter((candidate) => (
      candidate.port.materialId === port.materialId
      && candidate.port.direction === (port.dir === 'in' ? 'input' : 'output')
      && sameItemMaterial(candidate.port.itemMaterial, port.itemMaterial)
    ));
    const distinctRates = candidates.reduce<number[]>((rates, candidate) => (
      rates.some((rate) => near(rate, candidate.rate)) ? rates : [...rates, candidate.rate]
    ), []);
    projected.set(key, distinctRates.length === 1
      ? Object.freeze({ ...port, rate: distinctRates[0] }) as T
      : port);
  }
  return projected;
}

export function uniqueProviderPortRate(
  nodeData: ProcessNodeData,
  query: Readonly<{
    materialId: string;
    direction: 'input' | 'output';
    role?: ExplainedPort['role'];
    portKeyIncludes?: string;
  }>,
): number | undefined {
  const candidates = projectProcessNodeProviderPorts(nodeData).filter(({ port }) => (
    port.materialId === query.materialId
    && port.direction === query.direction
    && (query.role == null || port.role === query.role)
    && (query.portKeyIncludes == null || port.portKey.includes(query.portKeyIncludes))
  ));
  const rates = candidates.reduce<number[]>((values, candidate) => (
    values.some((value) => near(value, candidate.rate)) ? values : [...values, candidate.rate]
  ), []);
  return rates.length === 1 ? rates[0] : undefined;
}
