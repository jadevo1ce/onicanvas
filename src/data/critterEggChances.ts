import { critters } from './database';
import type { CritterConfig } from '../types';

export type EggChance = Readonly<{ egg: string; weight: number }>;
export const SWEETLE_GRUBFRUIT_EGG_CHANCE = 0.1957;
const SPECIAL_BREEDING = new Set(['Puft', 'PuftAlpha', 'PuftOxylite', 'PuftBleachstone', 'Moo', 'DieselMoo']);

export function supportsCritterEggChances(critterId: string): boolean {
  const critter = critters.find((entry) => entry.id === critterId);
  return !SPECIAL_BREEDING.has(critterId) && !!critter?.eggId && (critter.eggChances?.length ?? 0) > 1;
}

/** Defaults are planning assumptions; the tending estimate is eight successful visits from initial chances. */
export function defaultCritterEggChances(critterId: string, config: CritterConfig): EggChance[] {
  const critter = critters.find((entry) => entry.id === critterId);
  const rows: EggChance[] = critter?.eggChances?.length
    ? critter.eggChances.map((row: EggChance) => ({ ...row }))
    : critter?.eggId ? [{ egg: critter.eggId, weight: 1 }] : [];
  if (critterId === 'DivergentBeetle' && config.provideTending && config.sweetleTendingGrubfruit) {
    return rows.map((row) => ({ ...row, weight: row.egg === 'DivergentWormEgg' ? SWEETLE_GRUBFRUIT_EGG_CHANCE : 1 - SWEETLE_GRUBFRUIT_EGG_CHANCE }));
  }
  return rows;
}

/** Imported bad values never become negative eggs or a silently rescaled custom distribution. */
export function normalizedCritterEggOverrides(critterId: string, config: CritterConfig): Record<string, number> | undefined {
  if (config.eggChanceOverrides === undefined || !supportsCritterEggChances(critterId)) return undefined;
  const raw: unknown = config.eggChanceOverrides;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const critter = critters.find((entry) => entry.id === critterId)!;
  const variants = defaultCritterEggChances(critterId, config).filter((row) => row.egg !== critter.eggId);
  const result: Record<string, number> = {};
  for (const row of variants) {
    const value = (raw as Record<string, unknown>)[row.egg];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) result[row.egg] = value;
  }
  const sum = variants.reduce((total, row) => total + (result[row.egg] ?? row.weight), 0);
  return sum <= 1 + 1e-10 ? result : {};
}

export function critterEggChancesEnabled(config: CritterConfig): boolean {
  return config.considerMorphs === true;
}

export function resolveCritterEggChances(critterId: string, config: CritterConfig): EggChance[] {
  const rows = defaultCritterEggChances(critterId, config);
  if (!supportsCritterEggChances(critterId)) return rows;
  const critter = critters.find((entry) => entry.id === critterId)!;
  if (!critterEggChancesEnabled(config)) return rows.map((row) => ({ ...row, weight: row.egg === critter.eggId ? 1 : 0 }));
  const overrides = normalizedCritterEggOverrides(critterId, config);
  if (!overrides || Object.keys(overrides).length === 0) return rows;
  const variants = rows.filter((row) => row.egg !== critter.eggId);
  const sum = variants.reduce((total, row) => total + (overrides[row.egg] ?? row.weight), 0);
  return rows.map((row) => ({ ...row, weight: row.egg === critter.eggId ? Math.max(0, 1 - sum) : overrides[row.egg] ?? row.weight }));
}
