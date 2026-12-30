import { strict as assert } from 'node:assert';
import {
  OPEN_SOURCE_NOTICE_STORAGE_KEY,
  setOpenSourceNoticeOptOut,
  shouldShowOpenSourceNotice,
} from './TestVersionNotice';

const previousKey = 'oni-canvas.open-source-notice.v1';
const map = new Map<string, string>();
const memoryStorage = {
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => {
    map.set(key, value);
  },
  removeItem: (key: string) => {
    map.delete(key);
  },
};

assert.equal(shouldShowOpenSourceNotice(memoryStorage), true, 'First visit shows the notice');
map.set(previousKey, '1');
assert.equal(shouldShowOpenSourceNotice(memoryStorage), true, 'Closing the previous notice was not an opt-out');
assert.equal(map.has(OPEN_SOURCE_NOTICE_STORAGE_KEY), false, 'Reading the preference does not change it');

setOpenSourceNoticeOptOut(true, memoryStorage);
assert.equal(shouldShowOpenSourceNotice(memoryStorage), false, 'Explicit opt-out survives a new visit');
setOpenSourceNoticeOptOut(false, memoryStorage);
assert.equal(shouldShowOpenSourceNotice(memoryStorage), true, 'Unchecking restores the next visit');
assert.deepEqual([...map], [[previousKey, '1']], 'The old preference stays untouched');
map.set(OPEN_SOURCE_NOTICE_STORAGE_KEY, 'invalid');
assert.equal(shouldShowOpenSourceNotice(memoryStorage), true, 'Unrecognized preferences do not suppress the notice');

function blocked(): never {
  throw new Error('blocked');
}
for (const storage of [null, { getItem: blocked, setItem: blocked, removeItem: blocked }]) {
  assert.equal(shouldShowOpenSourceNotice(storage), true);
  assert.doesNotThrow(() => setOpenSourceNoticeOptOut(true, storage));
  assert.doesNotThrow(() => setOpenSourceNoticeOptOut(false, storage));
}

console.log('Open-source notice opt-out and storage fallback checks passed.');
