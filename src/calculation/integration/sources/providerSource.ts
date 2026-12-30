import { quantities, type SourceRational } from 'rattle-flow-engine';
import { replaySourceQuantity, type SourceFormulaCoefficient } from '../sourceFormula';
import type { ExplainedPort, ProcessCalculationBundle } from '../../runtime';
import { complexRecipes, critterFoodCalculations, critters } from '../../../data/database';
import { catalogCountedItemMassKg } from '../../../data/itemUnitModel';
import { isStagedFoodDehydratorRecipe, STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX } from '../../../data/smokerModel';
import type { Process } from '../../../data/processes';
import { classifyThermalSource } from './thermalSource';

const addRational = quantities.addRational;
const compareRational = quantities.compareRational;
const divideRational = quantities.divideRational;
const multiplyRational = quantities.multiplyRational;
const rationalApproximation = quantities.rationalApproximation;
const rationalFromIntegers = quantities.rationalFromIntegers;
const rationalFromNumber = quantities.rationalFromNumber;

type Exact = SourceRational | undefined;
const times = (a: Exact, b: Exact) => a && b && multiplyRational(a, b);
const plus = (a: Exact, b: Exact) => a && b && addRational(a, b);
const over = (a: Exact, b: Exact) => a && b && divideRational(a, b);

// The same frozen bundle supplies many recipe ports, particularly for a
// multi-food critter. Replay a shared lifecycle or work trace once per bundle.
const proofs = new WeakMap<ProcessCalculationBundle, Map<string, SourceFormulaCoefficient>>();
function metricSource(bundle: ProcessCalculationBundle, key: string) {
  const metric = bundle.metrics[key];
  if (!metric || metric.key !== key) return;
  const cached = proofs.get(bundle);
  if (cached?.has(key)) return cached.get(key);
  const source = replaySourceQuantity(metric, bundle.evidence);
  if (source && Object.isFrozen(bundle)) {
    if (cached) cached.set(key, source);
    else proofs.set(bundle, new Map([[key, source]]));
  }
  return source;
}

function updated(original: SourceFormulaCoefficient, value: Exact, ...dependencies: SourceFormulaCoefficient[]) {
  if (!value || compareRational(value, original.value) === 0) return original;
  const sourceIds = new Set([original, ...dependencies].flatMap(item => item.provenance.sourceIds));
  return Object.freeze({
    value,
    provenance: Object.freeze({ ...original.provenance, sourceIds: Object.freeze([...sourceIds].sort()) }),
  });
}

type Ingredient = { materialId: string; amountKg: number };
type Batch = { id: string; fabricator: string; time_s: number; ingredients?: Ingredient[]; results?: Ingredient[] };
const batches = new Map<string, Batch | undefined>();
for (const batch of complexRecipes as Batch[]) {
  const key = 'cr:' + batch.id;
  batches.set(key, batches.has(key) ? undefined : batch);
}

// processes.ts constructs batch rates from game amounts before manual-work
// applies its dynamic multiplier. Replay that division before it rounds to
// the base-rate fact. Additional active, heat and HEP ports are not batches.
function batchSource(process: Process, bundle: ProcessCalculationBundle, port: ExplainedPort,
  source: SourceFormulaCoefficient) {
  const id = isStagedFoodDehydratorRecipe(process.id)
    ? process.id.slice(0, -STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX.length) : process.id;
  const batch = batches.get(id);
  if (!batch || batch.fabricator !== process.entityId || batch.time_s !== process.batchSeconds || !(batch.time_s > 0)
    || !bundle.recipes.some(r => r.recipeKey === process.id && r.ports.includes(port))) return;
  const index = Number(port.portKey.split('/').at(-1));
  const input = port.direction === 'input';
  const base = (input ? process.inputs : process.outputs)[index];
  const raw = (input ? batch.ingredients : batch.results)?.[index];
  if (!base || !raw || base.rateBasis === 'active' || base.materialId !== port.materialId
    || raw.materialId !== port.materialId || port.portKey !== `${process.id}/${port.direction}/${port.materialId}/material/${index}`) return;
  const mass = catalogCountedItemMassKg(raw.materialId) ?? 1;
  if (raw.amountKg * mass * 1000 / batch.time_s !== base.rate) return;
  const kg = times(rationalFromNumber(raw.amountKg), rationalFromNumber(mass));
  const rate = over(times(kg, rationalFromNumber(1000)), rationalFromNumber(batch.time_s));
  const q = port.solverCoefficient;
  if (q.exact.kind !== 'quantity' || q.exact.unit.id !== 'g/second/process') return;
  const evidence = bundle.evidence.evidence(q.evidenceKey);
  const suffix = `${port.direction}.${index}`;
  if (evidence.kind === 'direct') {
    if (q.key !== `manual-work.fixed.${suffix}.solver-rate` || evidence.sourceId !== 'manual-work.source.game-data'
      || evidence.exact.kind !== 'quantity' || evidence.exact.value !== base.rate) return;
    return updated(source, rate);
  }
  if (evidence.kind !== 'formula' || q.key !== `manual-work.port.${suffix}.solver-rate`) return;
  const [fact, factor] = evidence.trace.inputs.map(entry => entry.binding);
  if (evidence.trace.inputs.length !== 2 || fact.kind !== 'fact' || factor.kind !== 'trace'
    || fact.metricId !== `manual-work.port.${suffix}.base-rate` || fact.sourceId !== 'manual-work.source.game-data'
    || fact.value.kind !== 'quantity' || fact.value.value !== base.rate
    || !['manual-work.batch-multiplier', 'manual-work.auto-batch-throughput'].includes(factor.metricId)) return;
  const scale = metricSource(bundle, factor.metricId);
  if (!scale) return;
  const multiplier = bundle.metrics[factor.metricId];
  const proof = bundle.evidence.evidence(multiplier.evidenceKey);
  if (proof.kind !== 'formula' || proof.trace !== factor.trace) return;
  const old = times(rationalFromNumber(base.rate), scale.value);
  if (!old || compareRational(old, source.value) !== 0) return;
  return updated(source, times(rate, scale.value), scale);
}

// Database policy rounds intake to hundredths, then uses that rounded intake
// for digestion. Preserve those two explicit Math.round decisions exactly.
// Find the diet through the recipe's own input, never by equal output rates.
function foodQuantity(process: Process, bundle: ProcessCalculationBundle, port: ExplainedPort, base: number) {
  const recipe = bundle.recipes.find(r => r.ports.includes(port));
  const foods = recipe?.ports.filter(p => {
    if (p.direction !== 'input' || !p.portKey.startsWith('ecology/')) return false;
    const evidence = bundle.evidence.evidence(p.solverCoefficient.evidenceKey);
    return evidence.kind === 'formula' && evidence.trace.inputs.some(i => i.metricId.endsWith('.fact.adult-rate'));
  });
  const animal = critters.find(c => c.id === process.entityId);
  if (!animal || foods?.length !== 1) return;
  const rows = critterFoodCalculations(animal).filter(row => row.food === foods[0].materialId);
  if (rows.length !== 1) return;
  const row = rows[0];
  const input = port.direction === 'input';
  if (port.materialId !== (input ? row.food : row.product) || base !== (input ? row.eatKg : row.produceKg)) return;
  const cents = Math.round((input ? row.unroundedEatKg : row.eatKg * row.conversionRate) * 100);
  if (Number.isSafeInteger(cents) && cents / 100 === base) return rationalFromIntegers(BigInt(cents), 100n);
}

function ecologySource(process: Process, bundle: ProcessCalculationBundle, port: ExplainedPort,
  source: SourceFormulaCoefficient) {
  const config = bundle.normalizedConfig as { critterId?: string } | undefined;
  if (config?.critterId !== process.entityId || !port.portKey.startsWith('ecology/')
    || !bundle.recipes.some(r => r.ports.includes(port))) return;
  const q = port.solverCoefficient;
  const evidence = bundle.evidence.evidence(q.evidenceKey);
  if (evidence.kind !== 'formula' || !q.key.endsWith('.solver') || q.exact.kind !== 'quantity'
    || q.exact.unit.id !== 'g/second/process' || !q.exact.unit.exactScale) return;
  const scale = q.exact.unit.exactScale;
  const fact = (name: string) => {
    const key = q.key.slice(0, -'.solver'.length) + '.fact.' + name;
    const binding = evidence.trace.inputs.find(item => item.metricId === key)?.binding;
    return binding?.kind === 'fact' && binding.value.kind === 'quantity' ? binding.value.value : undefined;
  };
  const metric = (name: string) => {
    const item = bundle.metrics['critter.reproduction.' + name];
    if (!item || item.exact.kind !== 'quantity' || item.exact.unit.id !== 'cycle') return;
    const proof = metricSource(bundle, item.key);
    return proof && { proof, cycles: item.exact.value };
  };
  const base = fact('adult-rate'), residence = fact('residence');
  const visits = fact('visits-per-cycle');
  if (base == null && residence == null && visits == null) return;
  const occupancy = metric('occupancy-cycles');
  if (!occupancy || !(occupancy.cycles > 0) || fact('one-critter') !== 1) return;
  const toRate = (kg: Exact) => over(kg, scale);
  if (residence != null) {
    // Turnover drops (including meat) and replacement egg shells share
    // the exact same lifecycle denominator as reproduction.
    if (residence !== occupancy.cycles) return;
    const drop = fact('drop'), egg = fact('egg-mass'), shell = fact('shell-fraction');
    const amount = drop != null ? rationalFromNumber(drop)
      : egg != null && shell != null && fact('replacement-egg') === 1
        ? times(rationalFromNumber(egg), rationalFromNumber(shell)) : undefined;
    const old = toRate(over(amount, rationalFromNumber(residence)));
    if (!old || compareRational(old, source.value) !== 0) return;
    return updated(source, toRate(over(amount, occupancy.proof.value)), occupancy.proof);
  }

  const adult = metric('adult-life'), baby = metric('baby-residence');
  const mu = fact('adult-metabolism'), relative = fact('baby-metabolism');
  const a = fact('adult-share'), b = fact('baby-share');
  if (!adult || !baby || a !== adult.cycles / occupancy.cycles || b !== baby.cycles / occupancy.cycles) return;
  if (visits != null) {
    const count = rationalFromNumber(visits);
    const old = toRate(times(count, plus(rationalFromNumber(a), rationalFromNumber(b))));
    if (!old || compareRational(old, source.value) !== 0) return;
    const living = over(plus(adult.proof.value, baby.proof.value), occupancy.proof.value);
    return updated(source, toRate(times(count, living)), adult.proof, baby.proof, occupancy.proof);
  }
  if (mu == null || relative == null || base == null) return;
  const blend = (amount: Exact, adults: Exact, babies: Exact) => toRate(times(
    times(amount, rationalFromNumber(mu)), plus(adults, times(rationalFromNumber(relative), babies)),
  ));
  const old = blend(rationalFromNumber(base), rationalFromNumber(a), rationalFromNumber(b));
  if (!old || compareRational(old, source.value) !== 0) return;
  const value = blend(foodQuantity(process, bundle, port, base),
    over(adult.proof.value, occupancy.proof.value), over(baby.proof.value, occupancy.proof.value));
  return updated(source, value, adult.proof, baby.proof, occupancy.proof);
}

/** Keep the native replay unless an identified catalog formula reproduces
 * the provider's original arithmetic and its verified inputs are available.
 * Never use a numerical approximation to reconstruct a fraction. */
export function replayProviderSource(
  process: Process, bundle: ProcessCalculationBundle, port: ExplainedPort,
): SourceFormulaCoefficient | undefined {
  const q = port.solverCoefficient;
  if (q.exact.kind === 'quantity' && !Number.isFinite(q.exact.value)) return;
  const thermal = bundle.providerId === 'temperature-change' || bundle.providerId === 'thermal-transition';
  if ((thermal && (port.materialId === 'Heat' || port.role === 'heat'))
    || q.key.startsWith('thermal-transition.heat.') || q.key.startsWith('temperature-change.heat.')) {
    const result = classifyThermalSource(process, bundle, port);
    return result.kind === 'coefficient' ? result.source : undefined;
  }
  const source = replaySourceQuantity(q, bundle.evidence);
  if (!source || process.calculation.providerId !== bundle.providerId || q.exact.kind !== 'quantity') return source;
  const enhanced = bundle.providerId === 'manual-work' && bundle.providerVersion === 4
    ? batchSource(process, bundle, port, source)
    : bundle.providerId === 'critter' && (bundle.providerVersion === 16 || bundle.providerVersion === 17)
      ? ecologySource(process, bundle, port, source) : undefined;
  if (!enhanced || enhanced === source) return source;
  const value = rationalApproximation(enhanced.value);
  if (value == null || Math.abs(value - q.exact.value) > 64 * Number.EPSILON * Math.max(1, Math.abs(q.exact.value))) return source;
  return enhanced;
}
