import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SHARE_CANVAS_VERSION, ShareStoreError, readShare, storeShare, validateSharePayload } from './share-store.mjs';

const material = (id, surplusPolicy) => ({
  id, type: 'material', position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water', ...(surplusPolicy === undefined ? {} : { surplusPolicy }),
    externalPort: { mode: 'pin', value: 10 } },
});
const system = (id, nodes) => ({
  id, type: 'system', position: { x: 0, y: 0 },
  data: { kind: 'system', name: id, implementation: { nodes, edges: [], ports: [] } },
});
const canvas = {
  format: 'oni-canvas', version: SHARE_CANVAS_VERSION,
  nodes: [material('root', 'hold'), system('outer', [material('nested', 'hold'),
    system('inner', [material('deep', 'all')])])],
  edges: [], moduleLabels: {},
};
const invalid = (value) => assert.throws(() => validateSharePayload({ canvas: value }),
  (error) => error instanceof ShareStoreError && error.code === 'invalid_canvas');

test('shared snapshots preserve all surplus modes through nested systems', async () => {
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-surplus-share-'));
  const now = new Date('2026-10-28T00:00:00.000Z');
  try {
    const stored = await storeShare(root, { canvas }, now);
    const loaded = await readShare(root, stored.id, new Date(now.getTime() + 1000));
    assert.deepEqual(JSON.parse(loaded.archive), canvas);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('shared surplus policy validation rejects invalid values at every depth', () => {
  for (const value of [null, 1, true, {}, [], 'unknown', 'HOLD', 'use']) {
    const top = structuredClone(canvas);
    top.nodes[0].data.surplusPolicy = value;
    invalid(top);
    const deep = structuredClone(canvas);
    deep.nodes[1].data.implementation.nodes[1].data.implementation.nodes[0].data.surplusPolicy = value;
    invalid(deep);
  }
  const nonMaterial = structuredClone(canvas);
  nonMaterial.nodes[1].data.surplusPolicy = 'hold';
  invalid(nonMaterial);
});

test('settlement modes and explicit cancellations survive sharing, with nested validation', () => {
  for (const mode of ['normal', 'breakpoint', 'all']) {
    const configured = structuredClone(canvas);
    configured.nodes[0].data.settlement = mode;
    assert.equal(JSON.parse(validateSharePayload({ canvas: configured }).archive).nodes[0].data.settlement, mode);
  }
  for (const value of [null, 1, true, {}, [], 'hold', 'unknown']) {
    const configured = structuredClone(canvas);
    configured.nodes[1].data.implementation.nodes[1].data.implementation.nodes[0].data.settlement = value;
    invalid(configured);
  }
  const nonMaterial = structuredClone(canvas);
  nonMaterial.nodes[1].data.settlement = 'all'; invalid(nonMaterial);
});

for (const [version, policy] of [[13, undefined], [14, 'use']]) test(`existing v${version} shares remain immutable for client migration`, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-surplus-legacy-share-'));
  const now = new Date('2026-10-28T00:00:00.000Z');
  try {
    const stored = await storeShare(root, { canvas }, now);
    const legacy = { ...canvas, version, nodes: [material('legacy', policy)], edges: [] };
    legacy.nodes[0].data.externalPort = { mode: 'balance', dir: 'out' };
    const dir = path.join(root, stored.id.slice(0, 2), stored.id);
    const archive = JSON.stringify(legacy);
    await writeFile(path.join(dir, 'canvas.json'), archive);
    await writeFile(path.join(dir, 'share.json'), JSON.stringify({ ...stored, version, nodeCount: 1, edgeCount: 0, bytes: Buffer.byteLength(archive) }));
    const loaded = await readShare(root, stored.id, new Date(now.getTime() + 1000));
    assert.equal(loaded.archive, archive);
    assert.equal(JSON.parse(loaded.archive).nodes[0].data.surplusPolicy, policy);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
