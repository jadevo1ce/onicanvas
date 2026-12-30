import { quantities, type SourceRational, type Recipe } from 'rattle-flow-engine';
import { projectProcessNodeProviderPorts } from '../providerProjection';
import { replaySourceQuantity } from '../sourceFormula';
import { POWER_STATION_TOOLS_MATERIAL_ID } from '../../../data/generatorTuneModel';
import type { ProcessNodeData } from '../../../types';

const addRational = quantities.addRational;
const negateRational = quantities.negateRational;

/** Material ports already use the regular recipe projection. Tune maintenance
 * is a separate node-level input shared by all active fuel recipes. */
export function generatorTuneInputSource(
  data: ProcessNodeData, rate: number | undefined,
): SourceRational | undefined {
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return;
  const ports = projectProcessNodeProviderPorts(data).filter(({ port }) =>
    port.materialId === POWER_STATION_TOOLS_MATERIAL_ID && port.direction === 'input'
    && port.portKey.includes('generator-tune'));
  // Numeric selection may accept several nearby rates. A source witness
  // requires one unambiguous maintenance port with the actual coefficient.
  if (ports.length !== 1) return;
  const { bundle, port, rate: actual } = ports[0];
  if (port.role !== 'maintenance' || actual !== rate) return;
  const source = replaySourceQuantity(port.solverCoefficient, bundle.evidence);
  if (source?.provenance.kind !== 'native-formula') return;
  return negateRational(source.value);
}

/** Apply the original floating subtraction even when source replay failed.
 * A zero net amount can still have unknown source terms on the same node. */
export function applyGeneratorTuneInput(
  recipe: Pick<Recipe, 'rates' | 'exactRates' | 'projectionRates'>, node: string, rate: number,
  input: SourceRational | undefined,
): void {
  const present = Object.hasOwn(recipe.rates, node);
  const prior = recipe.exactRates?.[node];
  recipe.rates[node] = (recipe.rates[node] ?? 0) - rate;
  // Numeric publication historically used the floating maintenance rate.
  // Keep every other projected coefficient, including an existing override.
  if (input || recipe.projectionRates?.[node]) {
    const projection = { ...(recipe.projectionRates ?? recipe.exactRates) };
    delete projection[node];
    recipe.projectionRates = Object.freeze(projection);
  }
  const total = present ? prior && input && addRational(prior, input) : input;
  if (!total && !prior) return;
  const exactRates = { ...recipe.exactRates };
  if (total) exactRates[node] = total;
  else delete exactRates[node];
  recipe.exactRates = Object.freeze(exactRates);
}
