import {
  flowUnitOf,
  flowUnitWord,
  foodCaloriesPerKgOf,
  type FlowUnit,
} from '../../data/database';
import { catalogCountedItemMassKg } from '../../data/itemUnitModel';
import { isLiveCritter, liveMassOf } from '../../data/liveCritter';
import type { DimensionVector, RoundingRule } from '../core';
import { nearest, type SemanticRegistry } from '../core';

export type EdgeDisplaySpec = Readonly<{
  unitId: string;
  symbol: string;
  dimension: DimensionVector;
  exactValue: (rateGs: number) => number;
  displayRounding: RoundingRule;
}>;

function countMassKg(materialId: string): number {
  return catalogCountedItemMassKg(materialId)
    ?? (isLiveCritter(materialId) ? liveMassOf(materialId) : 1);
}

function roundingFor(unit: FlowUnit, materialId: string): RoundingRule {
  if (unit === 'kcal') return nearest(0, '边标签显示为整数');
  if (unit === 'growth') return nearest(1, '边标签保留一位小数');
  if (unit === 'count' && materialId === 'Urchin') return nearest(4, '边标签保留四位小数');
  return nearest(2, '边标签保留两位小数');
}

/** Exact conversion from the internal g/s-like coefficient to the edge unit. */
export function edgeDisplaySpec(materialId: string): EdgeDisplaySpec | null {
  const unit = flowUnitOf(materialId);
  const symbol = `${flowUnitWord(materialId)}/周期·台`;
  if (unit === 'growth') return null;
  if (unit === 'distance') {
    return Object.freeze({
      unitId: 'edge/hex-cycle-building',
      symbol: `${flowUnitWord(materialId)}/周期·艘`,
      dimension: { distance: 1, time: -1, building: -1 },
      exactValue: (rateHexS) => rateHexS * 600,
      displayRounding: roundingFor(unit, materialId),
    });
  }
  if (unit === 'kg') {
    return Object.freeze({
      unitId: 'edge/kg-cycle-building',
      symbol,
      dimension: { mass: 1, time: -1, building: -1 },
      exactValue: (rateGs) => rateGs * 0.6,
      displayRounding: roundingFor(unit, materialId),
    });
  }
  if (unit === 'count') {
    const massKg = countMassKg(materialId);
    return Object.freeze({
      unitId: 'edge/count-cycle-building',
      symbol,
      dimension: { entity: 1, time: -1, building: -1 },
      exactValue: (rateGs) => rateGs * 0.6 / massKg,
      displayRounding: roundingFor(unit, materialId),
    });
  }
  if (unit === 'kcal') {
    const caloriesPerKg = materialId === 'Food' ? 1 : foodCaloriesPerKgOf(materialId);
    if (!(caloriesPerKg && caloriesPerKg > 0)) return null;
    return Object.freeze({
      unitId: 'edge/kcal-cycle-building',
      symbol,
      dimension: { energy: 1, time: -1, building: -1 },
      exactValue: (rateGs) => rateGs * 0.6 * caloriesPerKg,
      displayRounding: roundingFor(unit, materialId),
    });
  }
  if (unit === 'power') {
    return Object.freeze({
      unitId: 'edge/kj-cycle-building',
      symbol,
      dimension: { energy: 1, time: -1, building: -1 },
      exactValue: (rateGs) => rateGs * 0.6,
      displayRounding: roundingFor(unit, materialId),
    });
  }
  return Object.freeze({
    unitId: 'edge/mdtu-cycle-building',
    symbol,
    dimension: { heat: 1, time: -1, building: -1 },
    exactValue: (rateGs) => rateGs * 0.6,
    displayRounding: roundingFor(unit, materialId),
  });
}

export function registerEdgeDisplayUnit(semantics: SemanticRegistry, spec: EdgeDisplaySpec): void {
  if (semantics.units.has(spec.unitId)) return;
  semantics.units.register({
    id: spec.unitId,
    symbol: spec.symbol,
    dimension: spec.dimension,
    scale: 1,
  });
}
