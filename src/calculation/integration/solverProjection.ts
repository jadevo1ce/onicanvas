import { flowEnabled as flowKernelEnabled } from 'rattle-flow-engine';
import { replayProviderSource } from './sources/providerSource';
import type { ProcessNodeData } from '../../types';
import { evaluateProcessNodeCalculations } from '../providers/registry';
import type { ExplainedPort } from '../runtime';
import { addRational, compareRational, negateRational, rationalFromNumber, type SourceRational } from '../../explain/core/rational';
import { replaySourceQuantity } from './sourceFormula';
import { assertCanonicalRocketTravelRate } from '../providers/playerFlow';

export type ProviderRecipeRateProjection = Readonly<{
  providerId: string;
  providerVersion: number;
  recipeKey: string;
  rates: Readonly<Record<string, number>>;
  /** Keep both directions before same-material inputs and outputs cancel in rates. */
  materialFlows: Readonly<Record<string, { input: number; output: number }>>;
  /** Optional native source arithmetic, kept separately from display rates. */
  exactRates?: Readonly<Record<string, SourceRational>>;
  projectionRates?: Readonly<Record<string, SourceRational>>;
  priority?: number;
}>;

export type ProviderPortNodeResolver = (port: ExplainedPort) => string | undefined;

/** Projects native Bundle recipes into the material-node coefficients used by the LP bridge. */
export function projectProcessNodeProviderRecipes(
  nodeData: ProcessNodeData,
  resolveNode: ProviderPortNodeResolver,
): readonly ProviderRecipeRateProjection[] {
  const projected: ProviderRecipeRateProjection[] = [];
  for (const evaluated of evaluateProcessNodeCalculations(nodeData)) {
    for (const recipe of evaluated.bundle.recipes) {
      const rates: Record<string, number> = {};
      const materialFlows: Record<string, { input: number; output: number }> = {};
      const exactRates: Record<string, SourceRational> = {};
      const projectionRates: Record<string, SourceRational> = {};
      // The strict row verifier can run in either mode. Batch rates and
      // animal diets must replay the same source amounts on both paths.
      const id = evaluated.bundle.providerId;
      const enhanced = id === 'manual-work' || id === 'critter' || (flowKernelEnabled &&
        (id === 'temperature-change' || id === 'thermal-transition'));
      const missingExact = new Set<string>();
      let complete = true;
      for (const port of recipe.ports) {
        if (port.role === 'service' || port.role === 'maintenance') continue;
        const nodeId = resolveNode(port);
        if (!nodeId) continue;
        const evidence = evaluated.bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
        const value = port.solverCoefficient.exact;
        if (evidence.kind === 'unexplained'
          || evidence.coverage.mode !== 'native'
          || evidence.coverage.level === 'missing'
          || value.kind !== 'quantity') {
          complete = false;
          break;
        }
        assertCanonicalRocketTravelRate(port.materialId, value);
        const signedRate = port.direction === 'input' ? -value.value : value.value;
        rates[nodeId] = (rates[nodeId] ?? 0) + signedRate;
        if (!missingExact.has(nodeId)) {
          const original = replaySourceQuantity(port.solverCoefficient, evaluated.bundle.evidence);
          const source = enhanced ? replayProviderSource(evaluated.process, evaluated.bundle, port) : original;
          const append = (map: Record<string, SourceRational>, value: SourceRational | undefined) => {
            const signed = value && (port.direction === 'input' ? negateRational(value) : value);
            const total = signed && addRational(map[nodeId] ?? rationalFromNumber(0)!, signed);
            if (total) map[nodeId] = total;
            else delete map[nodeId];
            return total;
          };
          if (!append(exactRates, source?.value) || (enhanced && !append(projectionRates, original?.value))) {
            delete exactRates[nodeId];
            delete projectionRates[nodeId];
            missingExact.add(nodeId);
          }
        }
        const flow = materialFlows[nodeId] ?? { input: 0, output: 0 };
        // A signed coefficient (e.g. heat) can reverse its nominal port direction.
        // Keep both gross amounts nonnegative and rates = output - input.
        if (signedRate < 0) flow.input -= signedRate;
        else flow.output += signedRate;
        materialFlows[nodeId] = flow;
      }
      if (!complete) continue;
      projected.push(Object.freeze({
        providerId: evaluated.bundle.providerId,
        providerVersion: evaluated.bundle.providerVersion,
        recipeKey: recipe.recipeKey,
        rates: Object.freeze(rates),
        materialFlows: Object.freeze(Object.fromEntries(Object.entries(materialFlows)
          .map(([nodeId, flow]) => [nodeId, Object.freeze(flow)]))),
        ...(Object.keys(exactRates).length ? { exactRates: Object.freeze(exactRates) } : {}),
        ...(enhanced && !sameExactRates(projectionRates, exactRates)
          ? { projectionRates: Object.freeze(projectionRates) } : {}),
        ...(recipe.priority != null ? { priority: recipe.priority } : {}),
      }));
    }
  }
  return Object.freeze(projected);
}

function sameKeys(left: Readonly<Record<string, number>>, right: Readonly<Record<string, number>>): boolean {
  const leftKeys = Object.keys(left).filter((key) => Math.abs(left[key]) > 1e-12).sort();
  const rightKeys = Object.keys(right).filter((key) => Math.abs(right[key]) > 1e-12).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index]);
}

function sameRates(left: Readonly<Record<string, number>>, right: Readonly<Record<string, number>>): boolean {
  if (!sameKeys(left, right)) return false;
  return Object.keys(left).every((key) => {
    const scale = Math.max(1, Math.abs(left[key]), Math.abs(right[key] ?? 0));
    return Math.abs(left[key] - (right[key] ?? 0)) <= 1e-9 * scale;
  });
}

function sameMaterialFlows(
  left: ProviderRecipeRateProjection['materialFlows'],
  right: ProviderRecipeRateProjection['materialFlows'],
): boolean {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((nodeId) => (
    (['input', 'output'] as const).every((direction) => {
      const leftRate = left[nodeId]?.[direction] ?? 0;
      const rightRate = right[nodeId]?.[direction] ?? 0;
      return Math.abs(leftRate - rightRate) <= 1e-9 * Math.max(1, Math.abs(leftRate), Math.abs(rightRate));
    })
  ));
}

function sameExactRates(
  left: ProviderRecipeRateProjection['exactRates'],
  right: ProviderRecipeRateProjection['exactRates'],
): boolean {
  const keys = new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]);
  return [...keys].every((key) => left?.[key] != null && right?.[key] != null
    && compareRational(left[key], right[key]) === 0);
}

/**
 * Replaces only recipes with one unambiguous Provider topology. Multi-path
 * recipes remain on their old oracle until the Provider declares the split.
 */
export function applyProviderRecipeRates<T extends {
  rates: Record<string, number>;
  materialFlows?: Record<string, { input: number; output: number }>;
  exactRates?: Readonly<Record<string, SourceRational>>;
  projectionRates?: Readonly<Record<string, SourceRational>>;
  priority?: number;
}>(
  recipes: readonly T[],
  providerRecipes: readonly ProviderRecipeRateProjection[],
): number {
  let replaced = 0;
  for (const recipe of recipes) {
    const candidates = providerRecipes.filter((candidate) => sameKeys(recipe.rates, candidate.rates));
    const distinct = candidates.reduce<ProviderRecipeRateProjection[]>((rows, candidate) => (
      rows.some((row) => sameRates(row.rates, candidate.rates)
        && sameMaterialFlows(row.materialFlows, candidate.materialFlows)
        && sameExactRates(row.exactRates, candidate.exactRates)
        && row.priority === candidate.priority)
        ? rows
        : [...rows, candidate]
    ), []);
    // Equal net rates need not be the same recipe: 5 out / 3 in and 10 out / 8 in
    // have different behavior when a balance node is split. Only the original
    // directional coefficients may disambiguate such candidates.
    const matching = distinct.length > 1 && recipe.materialFlows
      ? distinct.filter((candidate) => sameMaterialFlows(recipe.materialFlows!, candidate.materialFlows))
      : distinct;
    if (matching.length !== 1) continue;
    recipe.rates = { ...matching[0].rates };
    recipe.materialFlows = Object.fromEntries(Object.entries(matching[0].materialFlows)
      .map(([nodeId, flow]) => [nodeId, { ...flow }]));
    if (matching[0].exactRates) recipe.exactRates = Object.freeze(Object.fromEntries(Object.entries(matching[0].exactRates)
      .map(([nodeId, value]) => [nodeId, Object.freeze({ ...value })])));
    else delete recipe.exactRates;
    if (matching[0].projectionRates) recipe.projectionRates = matching[0].projectionRates;
    if (matching[0].priority != null) recipe.priority = matching[0].priority;
    replaced += 1;
  }
  return replaced;
}
