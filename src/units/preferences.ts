export type TimeUnit = 'cycle' | 's';
export type HeatUnit = 'MDTU' | 'kDTU';
export type TemperatureUnit = 'C' | 'F' | 'K';
export type UnitPreferences = Readonly<{ time: TimeUnit; heat: HeatUnit; temperature: TemperatureUnit }>;

export const UNIT_STORAGE_KEY = 'oni-canvas.units.v1';
export const DEFAULT_UNIT_PREFERENCES: UnitPreferences = Object.freeze({ time: 'cycle', heat: 'MDTU', temperature: 'C' });

export function normalizeUnitPreferences(value: unknown): UnitPreferences {
  const candidate = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return Object.freeze({
    time: candidate.time === 's' ? 's' : 'cycle',
    heat: candidate.heat === 'kDTU' ? 'kDTU' : 'MDTU',
    temperature: candidate.temperature === 'F' || candidate.temperature === 'K' ? candidate.temperature : 'C',
  });
}

function readPreferences(): UnitPreferences {
  try {
    return normalizeUnitPreferences(JSON.parse(window.localStorage.getItem(UNIT_STORAGE_KEY) ?? 'null'));
  } catch {
    return DEFAULT_UNIT_PREFERENCES;
  }
}

let preferences = readPreferences();
const listeners = new Set<() => void>();

function publish(next: UnitPreferences): void {
  if (next.time === preferences.time && next.heat === preferences.heat && next.temperature === preferences.temperature) return;
  preferences = next;
  listeners.forEach(listener => listener());
}

export function getUnitPreferences(): UnitPreferences { return preferences; }
export function subscribeUnitPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setUnitPreferences(patch: Partial<UnitPreferences>): void {
  const next = normalizeUnitPreferences({ ...preferences, ...patch });
  try { window.localStorage.setItem(UNIT_STORAGE_KEY, JSON.stringify(next)); } catch { /* Session preference still works. */ }
  publish(next);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === UNIT_STORAGE_KEY) publish(readPreferences());
  });
  window.addEventListener('pageshow', () => publish(readPreferences()));
}
