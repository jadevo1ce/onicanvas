import { runtimeT } from './runtime';

const PROCESS_UNIT_KEYS: Readonly<Record<string, string>> = Object.freeze({
  '台': 'machine',
  '只': 'critter',
  '株': 'plant',
  '人': 'duplicant',
  '份': 'batch',
  '棵': 'tree',
  '座': 'facility',
  '个': 'item',
  '设备': 'device',
  '艘': 'rocket',
  '人次': 'visit',
  '人次/周期': 'visitPerCycle',
});

/**
 * Localize process scale bases at their final display boundary. The model
 * intentionally keeps ONI's compact Chinese counters for persistence and
 * calculations; every visual consumer shares this resolver instead of
 * duplicating switch statements.
 */
export function localizedProcessUnit(unit: string, count = 1): string {
  const normalized = unit.trim();
  if (!normalized) return unit;
  const key = PROCESS_UNIT_KEYS[normalized];
  if (!key) return unit;
  return runtimeT('interaction', `units.${key}`, normalized, { count });
}
