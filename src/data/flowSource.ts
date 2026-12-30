import {
  checkedQuantities as exact, flowEnabled as flowKernelEnabled, decimalSource, isDecimalText,
} from 'rattle-flow-engine';
import type { FlowValueSource } from '../types';
import type { SourceRational } from '../explain/core/rational';
import * as model from '../explain/core/rational';
import { flowToGs, flowUnitOf, foodCaloriesPerKgOf, plants } from './database';
import { catalogCountedItemMassKg } from './itemUnitModel';
import { isLiveCritter, liveMassOf } from './liveCritter';

// The database also imports UI/source-graph helpers during initialization. Read
// this derived table only after a caller actually needs a growth conversion.
let maturitySeconds: Map<string, number> | undefined;
function maturitySecondsOf(materialId: string): number | undefined {
  maturitySeconds ??= new Map(plants.map((plant) => [plant.id, plant.produces?.cropDuration_s ?? 0]));
  return maturitySeconds.get(materialId);
}

type FlowDraft = Required<Pick<FlowValueSource, 'rawDisplayValue' | 'rawTime' | 'rawHeat'>>;

function milli({unit, rawTime, rawHeat}: FlowValueSource) {
  return (unit === 'heat' && rawHeat === 'kDTU') || (unit === 'power' && rawTime === 's');
}

// Verify the archived numeric identity without requiring a representable
// fraction or a live arithmetic kernel. Partial drafts are not legacy pins.
function verifiedSource(materialId: string | undefined, value: number, source: unknown): FlowValueSource | undefined {
  if (!materialId || typeof materialId !== 'string' || !Number.isFinite(value)
    || source == null || typeof source !== 'object') return;
  const candidate = source as Partial<FlowValueSource>;
  const { schemaVersion, unit, displayValue, rawDisplayValue, rawTime, rawHeat } = candidate;
  if (schemaVersion !== 1 || candidate.materialId !== materialId || unit !== flowUnitOf(materialId)
    || typeof displayValue !== 'number' || !Number.isFinite(displayValue)
    || flowToGs(materialId, displayValue) !== value) return;
  const pin: FlowValueSource = { schemaVersion, materialId, unit, displayValue, rawDisplayValue, rawTime, rawHeat };
  if (rawDisplayValue === undefined && rawTime === undefined && rawHeat === undefined) return pin;
  if (value === 0 || !isDecimalText(rawDisplayValue) || (rawTime !== 'cycle' && rawTime !== 's')
    || (rawHeat !== 'MDTU' && rawHeat !== 'kDTU')) return;
  const scale = milli(pin) ? 1000 : 1;
  const seconds = rawTime === 's' ? 600 : 1;
  if (Number(rawDisplayValue) / (scale / seconds) === displayValue) return pin;
}

/** A valid authored pin remains identifiable when its exact fraction exceeds the source limit. */
export function hasAuthoredFlowSource(materialId: string | undefined, value: number, source: unknown): boolean {
  return verifiedSource(materialId, value, source)?.rawDisplayValue !== undefined;
}

const perCycle = { numerator: '1', denominator: '600' };
const perSecond = { numerator: '1', denominator: '1' };
const kiloPerCycle = { numerator: '5', denominator: '3' };
const kiloPerSecond = { numerator: '1000', denominator: '1' };

// Cancel the seconds and kilo factors before touching the authored digits.
// In particular, kg/s -> g/s is exactly 1000, not a conversion through kg/cycle.
function unitFactor(pin: FlowValueSource, authored: boolean, math: typeof model | typeof exact): SourceRational | undefined {
  const { materialId, unit } = pin;
  const seconds = authored && pin.rawTime === 's';
  if (unit === 'distance' || unit === 'g' || (authored && milli(pin))) return seconds ? perSecond : perCycle;
  const base = seconds ? kiloPerSecond : kiloPerCycle;
  if (unit === 'count') {
    const mass = math.rationalFromNumber(catalogCountedItemMassKg(materialId)
      ?? (isLiveCritter(materialId) ? liveMassOf(materialId) : 1));
    return mass && math.multiplyRational(base, mass);
  }
  if (unit === 'kcal' && materialId !== 'Food') {
    const calories = foodCaloriesPerKgOf(materialId);
    const density = calories == null ? undefined : math.rationalFromNumber(calories);
    return density && math.divideRational(base, density);
  }
  if (unit === 'growth') {
    // Keep the actual crop duration. Percent * duration/600 * 1000/100
    // gives duration/60 per second, with another 1/600 for per-cycle input.
    const duration = maturitySecondsOf(materialId);
    const fact = duration != null && duration > 0 ? math.rationalFromNumber(duration) : undefined;
    return fact && math.multiplyRational(fact, { numerator: '1', denominator: seconds ? '60' : '36000' });
  }
  return base;
}

/** Legacy v1 pins attest only to their canonical binary display value.
 * In solve mode exact operations require receipts on a strict runtime.
 * Editing and persisting a pin must remain possible without WebAssembly. */
export function flowSourceRational(
  materialId: string | undefined,
  value: number,
  source: unknown,
  solving = false,
): SourceRational | undefined {
  const pin = verifiedSource(materialId, value, source);
  if (!pin) return;
  const math = solving ? exact : model;
  const raw = pin.rawDisplayValue === undefined ? undefined : decimalSource(pin.rawDisplayValue, solving);
  if (pin.rawDisplayValue !== undefined && !raw) return;
  const authored = flowKernelEnabled && raw !== undefined;
  const amount = authored ? raw : math.rationalFromNumber(pin.displayValue);
  const factor = unitFactor(pin, authored, math);
  return amount && factor && math.multiplyRational(amount, factor);
}

/** Retains flowToGs's numeric contract and records the new input's source facts. */
export function flowToGsWithSource(materialId: string, displayValue: number, draft?: FlowDraft): {
  value: number;
  source: FlowValueSource;
  exactValue?: SourceRational;
} {
  const value = flowToGs(materialId, displayValue);
  const source: FlowValueSource = { ...draft, schemaVersion: 1, materialId, unit: flowUnitOf(materialId), displayValue };
  return { value, source, exactValue: flowSourceRational(materialId, value, source) };
}
