import duplicants from './oni/duplicants.json';
import type { DuplicantConfig } from '../types';
import { duplicantTraitStats } from './duplicantTraitsModel';

const biology = duplicants[0].biology;
export const DUPLICANT_BASE_AIR_GS = biology.oxygenPerSec_g;
export const DUPLICANT_CO2_CONVERSION = biology.co2ConversionRate;
// Build 744825: MinionModifiers/ContaminatedLungs, AirConsumptionRate +0.03 kg/s,
// Multiplier=0, Duration=0.2 cycles. Reapplication refreshes the 120-second effect.
export const YUCKY_LUNGS_EXTRA_AIR_GS = 30;

/** Polluted oxygen is planned as sustained direct breathing with full effect coverage. */
export function duplicantBreathingStats(config?: Pick<DuplicantConfig, 'pollutedOxygen' | 'traitCounts'>, fixedPopulation?: number) {
  const pollutedOxygen = config?.pollutedOxygen === true;
  const extraAirGs = pollutedOxygen ? YUCKY_LUNGS_EXTRA_AIR_GS : 0;
  const traitAirGs = duplicantTraitStats(config, fixedPopulation).airDeltaGs;
  const airGs = DUPLICANT_BASE_AIR_GS + extraAirGs + traitAirGs;
  return Object.freeze({
    pollutedOxygen,
    materialId: pollutedOxygen ? 'ContaminatedOxygen' : 'Oxygen',
    yuckyLungs: pollutedOxygen,
    extraAirGs,
    traitAirGs,
    airGs,
    co2Gs: airGs * DUPLICANT_CO2_CONVERSION,
  });
}
