import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CANVAS_LEGACY_PERSIST_KEY, CANVAS_PERSIST_KEY, CANVAS_PERSIST_VERSION, readCanvasCache } from './canvasStorageKey';

const original = JSON.parse(readFileSync(new URL('../../docs/research/calculator-optimization/fold-sucrose-original.canvas.json', import.meta.url), 'utf8'));
const previous = process.argv.includes('--pre-engine');
const sameSchema = process.argv.includes('--same-schema');
const quota = process.argv.includes('--quota');
const legacy = previous || sameSchema || quota ? readFileSync(0, 'utf8') : JSON.stringify({ version: 14, state: { ...original, autoSolve: false, userSystemTemplates: [] } });
const oldKey = previous ? 'oni-canvas-v22' : CANVAS_LEGACY_PERSIST_KEY;
const values = new Map([[oldKey, legacy]]);
if (previous) values.set('oni-canvas-v21', '{older-broken-copy');
const writes: string[] = [], deletes: string[] = [];
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { if (quota) throw new Error('simulated migration quota'); writes.push(key); values.set(key, value); },
  removeItem: (key: string) => { deletes.push(key); values.delete(key); },
};
(globalThis as { window?: unknown }).window = { localStorage: storage };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const { useStore } = await import('../store');
const { bootstrapCanvasPersistence } = await import('./bootstrapCanvasPersistence');
assert.equal((await bootstrapCanvasPersistence()).recovered, false);
assert.equal(values.get(oldKey), legacy, 'Upgrade must leave the old page its original data');
if (quota) {
  const { getPersistenceStorageFailure } = await import('./storageHealth');
  assert.ok(getPersistenceStorageFailure(), 'Migration quota failure must remain visible to the UI');
  assert.ok(useStore.getState().nodes.length > 0, 'The migrated graph must remain usable in memory');
  assert.equal(values.get(CANVAS_PERSIST_KEY), undefined);
  useStore.getState().setProcessCount('proc_239', 25);
  assert.equal(values.get(CANVAS_LEGACY_PERSIST_KEY), legacy);
  process.exit(0);
}
assert.equal(JSON.parse(values.get(CANVAS_PERSIST_KEY)!).version, CANVAS_PERSIST_VERSION);
if (previous) {
  const before = structuredClone(JSON.parse(legacy).state);
  const current = JSON.parse(values.get(CANVAS_PERSIST_KEY)!);
  assert.equal(CANVAS_PERSIST_KEY, 'oni-canvas-v23');
  for (const key of ['autoSolve', 'userSystemTemplates', 'nodes', 'edges', 'moduleLabels']) {
    assert.deepEqual(current.state[key], before[key], key + ' changed in the v22 import');
  }
  values.set(oldKey, JSON.stringify({ version:22, state:{ ...before, nodes:[], edges:[] } }));
  await useStore.persist.rehydrate();
  assert.equal(useStore.getState().sourceGraph.nodes.length, before.nodes.length);
  useStore.getState().setProcessCount('proc_239', 27);
  assert.equal(JSON.parse(values.get(oldKey)!).state.nodes.length, 0);
  assert(writes.length > 0 && writes.every(key => key === CANVAS_PERSIST_KEY));
  assert(!deletes.includes(oldKey));
  process.exit(0);
}
if (sameSchema) {
  values.set(CANVAS_LEGACY_PERSIST_KEY, '{old-page-overwrite');
  assert.notEqual(readCanvasCache(storage), '{old-page-overwrite', 'Same-schema legacy cache must be protected before the first edit');
  process.exit(0);
}
useStore.getState().setProcessCount('proc_239', 25);
useStore.getState().setMaterialSettlement('mat_42', 'all');
useStore.getState().saveFoldAsUserSystem('grp_82');
const current = values.get(CANVAS_PERSIST_KEY)!;
const oldEdit = JSON.parse(legacy);
oldEdit.state.nodes.find((n: { id: string }) => n.id === 'proc_239').data.count = 30;
values.set(CANVAS_LEGACY_PERSIST_KEY, JSON.stringify(oldEdit)); // An actual old bundle knows only this key.
await useStore.persist.rehydrate();
const person = useStore.getState().nodes.find(n => n.id === 'proc_239');
const sugar = useStore.getState().nodes.find(n => n.id === 'mat_42');
assert.ok(person?.data.kind === 'process' && person.data.count === 25);
assert.ok(sugar?.data.kind === 'material' && sugar.data.settlement === 'all');
assert.equal(useStore.getState().userSystemTemplates.length, 1);
assert.equal(readCanvasCache(storage), current);
assert.equal(values.get(CANVAS_LEGACY_PERSIST_KEY), JSON.stringify(oldEdit), 'Neither version overwrites the other edit');
useStore.getState().resetCanvas();
assert.equal(JSON.parse(values.get(CANVAS_PERSIST_KEY)!).state.nodes.length, 0);
await useStore.persist.rehydrate();
assert.equal(useStore.getState().nodes.length, 0, 'Explicitly empty current canvas must not resurrect the legacy canvas');
assert.equal(values.get(CANVAS_LEGACY_PERSIST_KEY), JSON.stringify(oldEdit));
assert.ok(writes.length > 0 && writes.every(key => key === CANVAS_PERSIST_KEY));
assert.ok(deletes.every(key => key !== CANVAS_PERSIST_KEY && key !== CANVAS_LEGACY_PERSIST_KEY));
// A corrupt current slot must be inspected as such, never silently replaced by an older graph.
values.set(CANVAS_PERSIST_KEY, '{broken');
assert.equal(readCanvasCache(storage), '{broken');
execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--same-schema'], { input: current, timeout: 15000 });
execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--pre-engine'], {
  input: JSON.stringify({ ...JSON.parse(current), version:22 }), timeout:15000,
});
execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--quota'], { input: legacy, timeout: 15000 });
console.log('Versioned cache: real legacy migration, stale old-tab writes, settings/templates, reload and explicit reset remain isolated.');
