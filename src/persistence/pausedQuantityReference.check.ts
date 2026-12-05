import { strict as assert } from 'node:assert';
import { CANVAS_FILE_VERSION, CANVAS_PERSIST_KEY, CANVAS_PERSIST_VERSION, CanvasDocumentError, decodeCanvasDocument } from './canvasDocument';

const material = { id: 'water', type: 'material', position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water', externalPort: {
    mode: 'reference', dir: 'in', nodeId: 'source', metric: 'inflow', factor: 1,
  } } };
const document = { format: 'oni-canvas', version: CANVAS_FILE_VERSION, nodes: [material], edges: [], moduleLabels: {} };
assert.throws(() => decodeCanvasDocument(JSON.stringify(document)),
  (e: unknown) => e instanceof CanvasDocumentError && e.code === 'unsupported-quantity-reference');
const ordinary = { ...material, data: { kind: 'material', materialId: 'Water' } };
assert.equal(decodeCanvasDocument(JSON.stringify({ ...document, nodes: [ordinary] })).version, CANVAS_FILE_VERSION);

// Do not roll back cache versions or overwrite an experimental saved canvas
// merely because its optional feature is paused on this branch.
const raw = JSON.stringify({ version: CANVAS_PERSIST_VERSION, state: {
  nodes: [material], edges: [], moduleLabels: {}, userSystemTemplates: [],
} });
const values = new Map([[CANVAS_PERSIST_KEY, raw]]);
let writes = 0;
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { if (key === CANVAS_PERSIST_KEY) writes++; values.set(key, value); },
  removeItem: (key: string) => { if (key === CANVAS_PERSIST_KEY) writes++; values.delete(key); },
};
(globalThis as { window?: unknown }).window = { localStorage: storage };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const { useStore } = await import('../store');
const merge = useStore.persist.getOptions().merge!;
assert.throws(() => merge({ nodes: [ordinary], edges: [], userSystemTemplates: [{
  schemaVersion: 7, id: 'experiment', name: 'Experiment', iconUrl: '', createdAt: 1,
  groupId: 'group', graph: { nodes: [material], edges: [] },
}] }, useStore.getState()),
  (e: unknown) => e instanceof CanvasDocumentError && e.code === 'unsupported-quantity-reference',
  'A paused reference in a personal template must preserve the cache too');
const { bootstrapCanvasPersistence } = await import('./bootstrapCanvasPersistence');
const result = await bootstrapCanvasPersistence();
assert.equal(result.cachePreserved, true);
assert.equal(result.pausedExperiment, true);
assert.equal(values.get(CANVAS_PERSIST_KEY), raw);
useStore.getState().setAutoSolve(false);
useStore.getState().addMaterialNode('Oxygen', { x: 1, y: 2 });
useStore.getState().resetCanvas();
assert.equal(writes, 0);
assert.equal(values.get(CANVAS_PERSIST_KEY), raw);
console.log('Paused quantity links are rejected explicitly; ordinary v18 documents open and experimental caches remain intact.');
