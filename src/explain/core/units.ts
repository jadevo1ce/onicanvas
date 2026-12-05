import type { DimensionAxis, DimensionVector, Quantity, UnitDefinition } from './model';
import { divideRational, multiplyRational, rationalFromNumber } from './rational';

const AXES: readonly DimensionAxis[] = ['mass', 'energy', 'time', 'entity', 'building', 'instance', 'event', 'temperature', 'power', 'heat', 'growth', 'distance'];
const EXACT_ONE = Object.freeze({ numerator: '1', denominator: '1' });

function cleanDimension(input: DimensionVector): DimensionVector {
  const output: Partial<Record<DimensionAxis, number>> = {};
  for (const axis of AXES) {
    const exponent = input[axis] ?? 0;
    if (Math.abs(exponent) > 1e-12) output[axis] = exponent;
  }
  return Object.freeze(output);
}

export function sameDimension(left: DimensionVector, right: DimensionVector): boolean {
  return AXES.every((axis) => Math.abs((left[axis] ?? 0) - (right[axis] ?? 0)) <= 1e-12);
}

function combineDimension(left: DimensionVector, right: DimensionVector, direction: 1 | -1): DimensionVector {
  const output: Partial<Record<DimensionAxis, number>> = {};
  for (const axis of AXES) output[axis] = (left[axis] ?? 0) + direction * (right[axis] ?? 0);
  return cleanDimension(output);
}

function scalarIdentity(unit: UnitDefinition, scalar: UnitDefinition): UnitDefinition {
  // Preserve the numeric identity shortcut without dropping a failed source
  // derivation carried by either operand.
  return scalar.exactScale === null && unit.exactScale !== null
    ? Object.freeze({ ...unit, exactScale: null })
    : unit;
}

export function multiplyUnits(left: UnitDefinition, right: UnitDefinition): UnitDefinition {
  if (left.id === 'scalar') return scalarIdentity(right, left);
  if (right.id === 'scalar') return scalarIdentity(left, right);
  // Unknown unit declarations retain the represented IEEE scale. Only an
  // explicit source ratio can replace it. A failed derivation remains failed;
  // its rounded product is not a new source value.
  const leftScale = left.exactScale === undefined ? rationalFromNumber(left.scale) : left.exactScale;
  const rightScale = right.exactScale === undefined ? rationalFromNumber(right.scale) : right.exactScale;
  return Object.freeze({
    id: `(${left.id}*${right.id})`,
    symbol: `${left.symbol}·${right.symbol}`,
    dimension: combineDimension(left.dimension, right.dimension, 1),
    scale: left.scale * right.scale,
    exactScale: leftScale && rightScale ? multiplyRational(leftScale, rightScale) ?? null : null,
  });
}

export function divideUnits(left: UnitDefinition, right: UnitDefinition): UnitDefinition {
  if (right.id === 'scalar') return scalarIdentity(left, right);
  const leftScale = left.exactScale === undefined ? rationalFromNumber(left.scale) : left.exactScale;
  const rightScale = right.exactScale === undefined ? rationalFromNumber(right.scale) : right.exactScale;
  return Object.freeze({
    id: `(${left.id}/${right.id})`,
    symbol: left.id === 'scalar' ? `1/${right.symbol}` : `${left.symbol}/${right.symbol}`,
    dimension: combineDimension(left.dimension, right.dimension, -1),
    scale: left.scale / right.scale,
    exactScale: leftScale && rightScale ? divideRational(leftScale, rightScale) ?? null : null,
  });
}

export function quantity(value: number, unit: UnitDefinition): Quantity {
  if (!Number.isFinite(value)) throw new Error(`Quantity must be finite, received ${value}`);
  return Object.freeze({ kind: 'quantity', value, unit });
}

export function convertQuantity(value: Quantity, target: UnitDefinition): Quantity {
  if (!sameDimension(value.unit.dimension, target.dimension)) {
    throw new Error(`Cannot convert ${value.unit.symbol} to ${target.symbol}: dimension mismatch`);
  }
  return quantity((value.value * value.unit.scale) / target.scale, target);
}

export function quantitiesNear(left: Quantity, right: Quantity, epsilon = 1e-9): boolean {
  if (!sameDimension(left.unit.dimension, right.unit.dimension)) return false;
  const converted = convertQuantity(right, left.unit);
  const scale = Math.max(1, Math.abs(left.value), Math.abs(converted.value));
  return Math.abs(left.value - converted.value) <= epsilon * scale;
}

export class UnitRegistry {
  private readonly definitions = new Map<string, UnitDefinition>();

  register(definition: UnitDefinition): UnitDefinition {
    if (this.definitions.has(definition.id)) throw new Error(`Duplicate unit id: ${definition.id}`);
    if (!definition.id.trim()) throw new Error('Unit id is required');
    if (!Number.isFinite(definition.scale) || definition.scale <= 0) throw new Error(`Invalid unit scale: ${definition.scale}`);
    const normalized = Object.freeze({
      ...definition,
      dimension: cleanDimension(definition.dimension),
      ...(definition.exactScale && { exactScale: Object.freeze({ ...definition.exactScale }) }),
    });
    this.definitions.set(normalized.id, normalized);
    return normalized;
  }

  get(id: string): UnitDefinition {
    const unit = this.definitions.get(id);
    if (!unit) throw new Error(`Unknown unit id: ${id}`);
    return unit;
  }

  has(id: string): boolean {
    return this.definitions.has(id);
  }

  all(): readonly UnitDefinition[] {
    return [...this.definitions.values()];
  }
}

export function createDefaultUnitRegistry(): UnitRegistry {
  const units = new UnitRegistry();
  units.register({ id: 'scalar', symbol: '', dimension: {}, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'percent', symbol: '%', dimension: {}, scale: 0.01, exactScale: { numerator: '1', denominator: '100' } });
  units.register({ id: 'cycle', symbol: '周期', dimension: { time: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'second', symbol: '秒', dimension: { time: 1 }, scale: 1 / 600, exactScale: { numerator: '1', denominator: '600' } });
  units.register({ id: 'kg', symbol: 'kg', dimension: { mass: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'g', symbol: 'g', dimension: { mass: 1 }, scale: 0.001, exactScale: { numerator: '1', denominator: '1000' } });
  units.register({ id: 'hex', symbol: '星图格', dimension: { distance: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'hex/cycle', symbol: '星图格/周期', dimension: { distance: 1, time: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'hex/cycle/process', symbol: '星图格/周期·单位过程', dimension: { distance: 1, time: -1, instance: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'hex/second/process', symbol: '星图格/s·单位过程', dimension: { distance: 1, time: -1, instance: -1 }, scale: 600, exactScale: { numerator: '600', denominator: '1' } });
  units.register({ id: 'kcal', symbol: 'kcal', dimension: { energy: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'celsius', symbol: '°C', dimension: { temperature: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'critter', symbol: '只', dimension: { entity: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'building', symbol: '台', dimension: { building: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'process-instance', symbol: '单位过程', dimension: { instance: 1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'per-critter', symbol: '次/只', dimension: { entity: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kg/critter', symbol: 'kg/只', dimension: { mass: 1, entity: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: '1/cycle', symbol: '1/周期', dimension: { time: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: '1/cycle/critter', symbol: '次/周期·只', dimension: { time: -1, entity: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kg/cycle', symbol: 'kg/周期', dimension: { mass: 1, time: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kg/cycle/building', symbol: 'kg/周期·台', dimension: { mass: 1, time: -1, building: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kg/cycle/critter', symbol: 'kg/周期·只', dimension: { mass: 1, time: -1, entity: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kg/cycle/process', symbol: 'kg/周期·单位过程', dimension: { mass: 1, time: -1, instance: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'g/second/process', symbol: 'g/s·单位过程', dimension: { mass: 1, time: -1, instance: -1 }, scale: 0.6, exactScale: { numerator: '3', denominator: '5' } });
  units.register({ id: 'watt/process', symbol: 'W/单位过程', dimension: { power: 1, instance: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kDTU/second/process', symbol: 'kDTU/s·单位过程', dimension: { heat: 1, time: -1, instance: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kcal/kg', symbol: 'kcal/kg', dimension: { energy: 1, mass: -1 }, scale: 1, exactScale: EXACT_ONE });
  units.register({ id: 'kcal/cycle/critter', symbol: 'kcal/周期·只', dimension: { energy: 1, time: -1, entity: -1 }, scale: 1, exactScale: EXACT_ONE });
  return units;
}
