import { foods } from './database';
import type { SapTreeConfig } from '../types';

const KG_CYCLE_TO_GS = 1000 / 600;

export const SAP_TREE_ID = 'SapTree';
export const SAP_TREE_PROCESS_ID = 'p:SapTree';
export const SAP_TREE_NAME = '试验体52B';
export const SAP_TREE_DEFAULT_FOOD_ID = 'Burger';

export const SAP_TREE_FOOD_EAT_KG_S = 0.05;
export const SAP_TREE_RESIN_PER_1000_KCAL_KG = 5;
export const SAP_TREE_RESIN_OOZE_KG_S = 2;
export const SAP_TREE_RESIN_BATCH_KG = 5;
// 反编译里树液以 5kg 胃容量分批吐出；额外批次间隔用于对齐 wiki/实测的高能食物约 450kg/周期级别。
export const SAP_TREE_BATCH_OVERHEAD_S = 5 / 6;

export type SapTreeFoodPort = {
  foodId: string;
  foodName: string;
  calories: number;
  foodKgPerCycle: number;
  resinKgPerCycle: number;
  foodRate: number;
  resinRate: number;
  secondsPerKgFood: number;
  secondsPerCycleAtFullRate: number;
};

export type SapTreePorts = {
  inputs: { materialId: string; rate: number }[];
  outputs: { materialId: string; rate: number }[];
  meta: {
    foodPorts: SapTreeFoodPort[];
    selectedFoodIds: string[];
    resinMaterialId: 'Resin';
    fixedCount: 1;
  };
};

const foodById = new Map((foods as { id: string; name: string; calories: number }[]).map((f) => [f.id, f]));

const uniq = (ids: string[]): string[] => [...new Set(ids.filter((id) => !!foodById.get(id)))];

export function sapTreeFoodIds(config?: SapTreeConfig): string[] {
  const ids = uniq(config?.foodIds ?? []);
  return ids.length ? ids : [SAP_TREE_DEFAULT_FOOD_ID];
}

export const DEFAULT_SAP_TREE_CONFIG: SapTreeConfig = {
  foodIds: [SAP_TREE_DEFAULT_FOOD_ID],
};

export function sapTreeFoodPort(foodId: string): SapTreeFoodPort | null {
  const food = foodById.get(foodId);
  if (!food || food.calories <= 0) return null;
  const resinKgPerKgFood = food.calories * SAP_TREE_RESIN_PER_1000_KCAL_KG / 1000;
  const secondsPerKgFood = (1 / SAP_TREE_FOOD_EAT_KG_S)
    + (resinKgPerKgFood / SAP_TREE_RESIN_OOZE_KG_S)
    + (resinKgPerKgFood / SAP_TREE_RESIN_BATCH_KG) * SAP_TREE_BATCH_OVERHEAD_S;
  const foodKgPerCycle = 600 / secondsPerKgFood;
  const resinKgPerCycle = foodKgPerCycle * resinKgPerKgFood;
  return {
    foodId,
    foodName: food.name,
    calories: food.calories,
    foodKgPerCycle,
    resinKgPerCycle,
    foodRate: foodKgPerCycle * KG_CYCLE_TO_GS,
    resinRate: resinKgPerCycle * KG_CYCLE_TO_GS,
    secondsPerKgFood,
    secondsPerCycleAtFullRate: foodKgPerCycle * secondsPerKgFood,
  };
}

export function sapTreePorts(config?: SapTreeConfig): SapTreePorts {
  const foodPorts = sapTreeFoodIds(config).map(sapTreeFoodPort).filter((p): p is SapTreeFoodPort => !!p);
  return {
    inputs: foodPorts.map((p) => ({ materialId: p.foodId, rate: p.foodRate })),
    outputs: foodPorts.length ? [{ materialId: 'Resin', rate: Math.max(...foodPorts.map((p) => p.resinRate)) }] : [],
    meta: {
      foodPorts,
      selectedFoodIds: foodPorts.map((p) => p.foodId),
      resinMaterialId: 'Resin',
      fixedCount: 1,
    },
  };
}
