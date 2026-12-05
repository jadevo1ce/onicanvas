import type { FarmStationNodeConfig } from '../types';
import { DEFAULT_WORKER_ATTRIBUTE_LEVEL } from './attributeDefaults';
import {
  FARM_STATION_TOOLS_MASS_KG,
  FARM_STATION_TOOLS_MATERIAL_ID,
} from './specialMaterials';

export const FARM_STATION_ENTITY_ID = 'FarmStation';
export const FARM_STATION_PROCESS_ID = 'b:FarmStation#tools';
export const FARM_STATION_FERTILIZER_MATERIAL_ID = 'Fertilizer';
export const FARM_STATION_BASE_CRAFT_SECONDS = 15;
export const FARM_STATION_MACHINERY_BONUS_PER_POINT = 0.1;
export const FARM_STATION_LIGHT_BONUS = 0.15;

export type NormalizedFarmStationNodeConfig = {
  makerMachinery: number;
  makerLit: boolean;
};

export type FarmStationStats = NormalizedFarmStationNodeConfig & {
  workSpeed: number;
  craftSeconds: number;
  itemsPerCycle: number;
  inputRateGs: number;
  outputRateGs: number;
};

export const DEFAULT_FARM_STATION_CONFIG: Readonly<NormalizedFarmStationNodeConfig> = {
  makerMachinery: DEFAULT_WORKER_ATTRIBUTE_LEVEL,
  makerLit: false,
};

const nonnegativeFinite = (value: unknown, fallback = 0): number => (
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback
);

export function normalizeFarmStationConfig(
  config: Partial<FarmStationNodeConfig> = {},
): NormalizedFarmStationNodeConfig {
  return {
    makerMachinery: config.makerMachinery == null
      ? DEFAULT_WORKER_ATTRIBUTE_LEVEL
      : nonnegativeFinite(config.makerMachinery),
    makerLit: config.makerLit === true,
  };
}

/**
 * U59 最终由 MachinerySpeed 控制作业速度；农业属性只延长植物上的农夫之触。
 * 工作位置有光时沿用 Workable 的 +15% 明亮工作区加成。
 */
export function farmStationStats(config: Partial<FarmStationNodeConfig> = {}): FarmStationStats {
  const normalized = normalizeFarmStationConfig(config);
  const workSpeed = 1
    + FARM_STATION_MACHINERY_BONUS_PER_POINT * normalized.makerMachinery
    + (normalized.makerLit ? FARM_STATION_LIGHT_BONUS : 0);
  const craftSeconds = FARM_STATION_BASE_CRAFT_SECONDS / workSpeed;
  const itemsPerCycle = 600 / craftSeconds;
  const massRateGs = FARM_STATION_TOOLS_MASS_KG * 1000 / craftSeconds;
  return {
    ...normalized,
    workSpeed,
    craftSeconds,
    itemsPerCycle,
    inputRateGs: massRateGs,
    outputRateGs: massRateGs,
  };
}

export function farmStationPorts(config: Partial<FarmStationNodeConfig> = {}) {
  const stats = farmStationStats(config);
  return {
    inputs: [{ materialId: FARM_STATION_FERTILIZER_MATERIAL_ID, rate: stats.inputRateGs }],
    outputs: [{ materialId: FARM_STATION_TOOLS_MATERIAL_ID, rate: stats.outputRateGs }],
    meta: stats,
  };
}
