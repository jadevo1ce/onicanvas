import { strict as assert } from 'node:assert';
import {
  OPEN_SOURCE_NOTICE_STORAGE_KEY,
  markOpenSourceNoticeDismissed,
  shouldShowOpenSourceNotice,
} from './TestVersionNotice';

const map = new Map<string, string>();
const memoryStorage = {
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => {
    map.set(key, value);
  },
};

assert.equal(shouldShowOpenSourceNotice(memoryStorage), true, 'First visit should show the open-source notice');

markOpenSourceNoticeDismissed(memoryStorage);
assert.equal(map.get(OPEN_SOURCE_NOTICE_STORAGE_KEY), '1', 'Dismissal should persist in localStorage');
assert.equal(shouldShowOpenSourceNotice(memoryStorage), false, 'Subsequent visits should not re-open the notice');

const throwingStorage = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};
assert.equal(shouldShowOpenSourceNotice(throwingStorage), true, 'Blocked storage should fall back safely');
assert.doesNotThrow(() => markOpenSourceNoticeDismissed(throwingStorage), 'Blocked storage write should not throw');

console.log('Open-source notice one-time display persistence check passed.');
