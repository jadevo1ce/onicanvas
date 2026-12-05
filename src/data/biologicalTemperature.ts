import type { BiologicalTemperatureConfig } from '../types';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function normalizeBiologicalTemperature(raw?: Partial<BiologicalTemperatureConfig>): BiologicalTemperatureConfig {
  return {
    enabled: raw?.enabled === true, mode: raw?.mode === 'precise' ? 'precise' : 'rough',
    fromC: finite(raw?.fromC) ? Math.max(-273.15, raw.fromC) : 25,
    toC: finite(raw?.toC) ? Math.max(-273.15, raw.toC) : 10,
    environmentId: typeof raw?.environmentId === 'string' ? raw.environmentId : 'Hydrogen',
    environmentC: finite(raw?.environmentC) ? Math.max(-273.15, raw.environmentC) : 10,
    replacementCycles: finite(raw?.replacementCycles) && raw.replacementCycles > 0 ? raw.replacementCycles : 100,
    cellMassKg: finite(raw?.cellMassKg) && raw.cellMassKg > 0 ? raw.cellMassKg : 1,
  };
}
