import type { ThermalPluginConfig } from '../types';
const THERMAL_PLUGIN_KINDS = ['temperature', 'exchange', 'lifetime'] as const;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export function validThermalPluginConfig(value: unknown): value is ThermalPluginConfig {
  if (!value || typeof value !== 'object') return false;
  const v = value as ThermalPluginConfig;
  return THERMAL_PLUGIN_KINDS.includes(v.mode) && finite(v.fromC) && v.fromC >= -273.15
    && finite(v.toC) && v.toC >= -273.15 && finite(v.durationCycles) && v.durationCycles >= 0
    && !!v.body && typeof v.body === 'object' && !Array.isArray(v.body)
    && ['massKg', 'specificHeat', 'conductivity'].every((key) => {
      const n = v.body[key as keyof typeof v.body];
      return n === undefined || (finite(n) && n > 0);
    })
    && !!v.environment && !Array.isArray(v.environment) && typeof v.environment.materialId === 'string'
    && finite(v.environment.temperatureC) && v.environment.temperatureC >= -273.15
    && finite(v.environment.cellMassKg) && v.environment.cellMassKg > 0;
}

