import { formatEnergyKJPerCycle as canonicalEnergy, formatPowerW as canonicalPower } from '../data/powerModel';
import { getUnitPreferences } from './preferences';
import { presentQuantityText } from './presentation';

export function formatEnergyKJPerCycle(value: number): string {
  return getUnitPreferences().time === 'cycle' ? canonicalEnergy(value) : canonicalPower(value / 0.6);
}
