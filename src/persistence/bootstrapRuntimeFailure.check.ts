import { strict as assert } from 'node:assert';
import { CANVAS_PERSIST_KEY, CANVAS_PERSIST_VERSION } from './canvasDocument';

const saved = JSON.stringify({ version: CANVAS_PERSIST_VERSION, state: {
  nodes: [{ id: 'saved-water', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
  edges: [], moduleLabels: {},
} });
const values = new Map([[CANVAS_PERSIST_KEY, saved]]);
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};
(globalThis as { window?: unknown }).window = { localStorage: storage };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const { useStore } = await import('../store');
const { bootstrapCanvasPersistence } = await import('./bootstrapCanvasPersistence');
const merge = useStore.persist.getOptions().merge!;
useStore.persist.setOptions({ merge: () => { throw new ReferenceError('simulated incomplete hot reload'); } });
const result = await bootstrapCanvasPersistence();
assert.equal(result.cachePreserved, true);
assert.equal(values.get(CANVAS_PERSIST_KEY), saved, 'A runtime error must not clear or overwrite the original graph');
assert.equal(useStore.getState().nodes.length, 0);
useStore.getState().addMaterialNode('Oxygen', { x: 200, y: 0 });
assert.equal(useStore.getState().nodes.length, 1);
assert.equal(values.get(CANVAS_PERSIST_KEY), saved, 'Edits in the fallback session cannot overwrite the saved graph');
useStore.persist.setOptions({ merge, storage: {
  getItem: (key) => JSON.parse(storage.getItem(key) ?? 'null'),
  setItem: (key, value) => storage.setItem(key, JSON.stringify(value)),
  removeItem: storage.removeItem,
} });
await useStore.persist.rehydrate();
assert.equal(useStore.getState().nodes[0]?.id, 'saved-water', 'After the runtime recovers, the original graph can be restored');
console.log('Bootstrap runtime failure preserves the cache, isolates subsequent edits, and allows restoration.');
