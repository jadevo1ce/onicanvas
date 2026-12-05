import { useSyncExternalStore } from 'react';
import { DEFAULT_UNIT_PREFERENCES, getUnitPreferences, subscribeUnitPreferences } from './preferences';

export function useUnitPreferences() {
  return useSyncExternalStore(subscribeUnitPreferences, getUnitPreferences, () => DEFAULT_UNIT_PREFERENCES);
}
