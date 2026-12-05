import type { DataMinerNodeConfig } from '../types';

export const DATA_MINER_ID = 'DataMiner';
export const DATA_MINER_PROCESS_ID = 'cr:DataMiner_I_Polypropylene_O_OrbitalResearchDatabank';
export const DATA_MINER_POWER_W = 1000;
export const DATA_MINER_BASE_SECONDS = 200;
export const DATA_MINER_PLASTIC_KG_PER_BANK = 5;
export const DATA_MINER_MIN_TEMPERATURE_C = -273.15;
export const DATA_MINER_FAST_TEMPERATURE_C = -263.15;
export const DATA_MINER_SLOW_TEMPERATURE_C = 51.85;
export const DATA_MINER_MIN_EFFICIENCY = 0.6;
export const DATA_MINER_MAX_EFFICIENCY = 16 / 3;
export const DEFAULT_DATA_MINER_CONFIG: Readonly<Required<DataMinerNodeConfig>> = Object.freeze({ temperatureC: 20 });

export function normalizeDataMinerConfig(config?: Partial<DataMinerNodeConfig>): Required<DataMinerNodeConfig> {
  return { temperatureC: Number.isFinite(config?.temperatureC)
    ? Math.max(DATA_MINER_MIN_TEMPERATURE_C, Number(config?.temperatureC))
    : DEFAULT_DATA_MINER_CONFIG.temperatureC };
}

/** DataMiner.ComputeWorkProgress uses the building's PrimaryElement temperature.
 * The 10–325 K interpolation is clamped; neither plastic nor ambient temperature
 * nor Duplicant work bonuses enter this automatic fabricator's speed. */
export function dataMinerPorts(config?: Partial<DataMinerNodeConfig>) {
  const normalized = normalizeDataMinerConfig(config);
  const fraction = Math.min(1, Math.max(0,
    (normalized.temperatureC - DATA_MINER_FAST_TEMPERATURE_C)
      / (DATA_MINER_SLOW_TEMPERATURE_C - DATA_MINER_FAST_TEMPERATURE_C)));
  const efficiency = DATA_MINER_MAX_EFFICIENCY
    + (DATA_MINER_MIN_EFFICIENCY - DATA_MINER_MAX_EFFICIENCY) * fraction;
  const secondsPerBank = DATA_MINER_BASE_SECONDS / efficiency;
  return {
    inputs: [{ materialId: 'Polypropylene', rate: DATA_MINER_PLASTIC_KG_PER_BANK * 1000 / secondsPerBank }],
    // Counted databanks have a catalog mass of 1 kg; internal flow uses g/s.
    outputs: [{ materialId: 'OrbitalResearchDatabank', rate: 1000 / secondsPerBank }],
    meta: { config: normalized, efficiency, secondsPerBank, banksPerCycle: 600 / secondsPerBank },
  };
}
