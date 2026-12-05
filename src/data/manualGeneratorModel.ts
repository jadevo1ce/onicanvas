import type { ManualGeneratorConfig } from '../types';

export const MANUAL_GENERATOR_ID = 'ManualGenerator';
export const MANUAL_GENERATOR_PROCESS_ID = 'b:ManualGenerator#power';
export const MANUAL_GENERATOR_POWER_W = 400;
export const MANUAL_GENERATOR_CYCLE_SECONDS = 600;

export const DEFAULT_MANUAL_GENERATOR_CONFIG: Readonly<Required<ManualGeneratorConfig>> = {
  utilization: 1,
};

const clamp01 = (value: unknown): number => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 1;
  return Math.max(0, Math.min(1, numeric));
};

export function normalizeManualGeneratorConfig(config?: ManualGeneratorConfig): Required<ManualGeneratorConfig> {
  return { utilization: clamp01(config?.utilization) };
}

export function manualGeneratorStats(config?: ManualGeneratorConfig) {
  const { utilization } = normalizeManualGeneratorConfig(config);
  return {
    utilization,
    nameplatePowerW: MANUAL_GENERATOR_POWER_W,
    averagePowerW: MANUAL_GENERATOR_POWER_W * utilization,
    averageDuplicants: utilization,
    laborSecondsPerCycle: MANUAL_GENERATOR_CYCLE_SECONDS * utilization,
    energyKJPerCycle: MANUAL_GENERATOR_POWER_W * MANUAL_GENERATOR_CYCLE_SECONDS * utilization / 1000,
  };
}
