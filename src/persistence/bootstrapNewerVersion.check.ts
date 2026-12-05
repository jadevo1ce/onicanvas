import { strict as assert } from 'node:assert';
import { CANVAS_PERSIST_KEY, CANVAS_PERSIST_VERSION, inspectPersistedEnvelope } from './canvasDocument';

const raw = JSON.stringify({ version: CANVAS_PERSIST_VERSION + 1, state: {
  nodes: [{ id: 'future-water', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
  edges: [], moduleLabels: { important: 'Future archive' }, userSystemTemplates: [{ future: true }],
} });
const inspected = inspectPersistedEnvelope(raw);
assert.ok(!inspected.ok && inspected.newerVersion === CANVAS_PERSIST_VERSION + 1);
const values = new Map([[CANVAS_PERSIST_KEY, raw]]);
let writes = 0, deletions = 0;
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { if (key === CANVAS_PERSIST_KEY) writes++; values.set(key, value); },
  removeItem: (key: string) => { if (key === CANVAS_PERSIST_KEY) deletions++; values.delete(key); },
};
(globalThis as { window?: unknown }).window = { localStorage: storage };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const { useStore } = await import('../store');
const { bootstrapCanvasPersistence } = await import('./bootstrapCanvasPersistence');
const result = await bootstrapCanvasPersistence();
assert.equal(result.cachePreserved, true);
assert.equal(useStore.persist.hasHydrated(), true);
assert.equal(values.get(CANVAS_PERSIST_KEY), raw);
assert.equal(useStore.getState().nodes.length, 0);
useStore.getState().setAutoSolve(false);
useStore.getState().addMaterialNode('Oxygen', { x: 1, y: 2 });
useStore.getState().resetCanvas();
assert.equal(writes, 0, 'Fallback editing must never overwrite the newer archive');
assert.equal(deletions, 0, 'Downgrading must never delete the newer archive');
assert.equal(values.get(CANVAS_PERSIST_KEY), raw);
console.log('Newer saved versions survive downgrade startup, editing and reset byte-for-byte; fallback is memory-only.');
