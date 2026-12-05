import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  SHARE_CANVAS_VERSION,
  SHARE_RETENTION_MS,
  ShareStoreError,
  pruneExpiredShares,
  readShare,
  storeShare,
  validateSharePayload,
} from './share-store.mjs';

const CANVAS = {
  format: 'oni-canvas',
  version: SHARE_CANVAS_VERSION,
  nodes: [
    { id: 'a', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } },
    { id: 'b', position: { x: 120, y: 0 }, data: { kind: 'material', materialId: 'Steam' } },
  ],
  edges: [{ id: 'e', source: 'a', target: 'b', data: { rate: 1000 } }],
  moduleLabels: {},
};

test('validateSharePayload accepts the current canvas and counts graph contents', () => {
  const result = validateSharePayload({ canvas: CANVAS });
  assert.equal(result.nodeCount, 2);
  assert.equal(result.edgeCount, 1);
  assert.deepEqual(JSON.parse(result.archive), CANVAS);
});

test('current shares reject retired operating modes in the canvas and nested systems', () => {
  for (const mode of ['run', 'cap']) {
    const process = { id: 'process', position: { x: 0, y: 0 }, data: {
      kind: 'process', processId: 'b:Electrolyzer#0', pinned: true, count: 2, mode,
    } };
    for (const nodes of [[process], [{ id: 'system', position: { x: 0, y: 0 }, data: {
      kind: 'system', name: 'nested', implementation: { nodes: [process], edges: [], ports: [] },
    } }]]) {
      assert.throws(() => validateSharePayload({ canvas: { ...CANVAS, nodes, edges: [] } }),
        error => error instanceof ShareStoreError && error.code === 'invalid_canvas');
    }
  }
});

test('share uploads accept the frontend canvas export version without rewriting it', async () => {
  const frontendSource = await readFile(
    new URL('../src/persistence/canvasDocument.ts', import.meta.url),
    'utf8',
  );
  const match = /export const CANVAS_FILE_VERSION = (\d+);/u.exec(frontendSource);
  assert.ok(match, 'frontend canvas version declaration is missing');
  // A protected rollback serves an older frontend while also accepting the
  // newer page's uploads. Both need compatibility, not equal maximum versions.
  const canvas = { ...CANVAS, version: Number(match[1]) };
  const result = validateSharePayload({ canvas });
  assert.equal(result.version, canvas.version);
  assert.deepEqual(JSON.parse(result.archive), canvas);
});

test('validateSharePayload rejects unsupported versions and dangling edges', () => {
  for (const version of [7, 16, 17.5, '17', undefined, SHARE_CANVAS_VERSION + 1]) assert.throws(
    () => validateSharePayload({ canvas: { ...CANVAS, version } }),
    (error) => error instanceof ShareStoreError
      && error.code === 'invalid_canvas'
      && error.message === `只支持 v17 或 v${SHARE_CANVAS_VERSION} 画布存档`,
  );
  for (const version of [17, 18]) assert.throws(
    () => validateSharePayload({ canvas: { ...CANVAS, version, edges: [{ id: 'e', source: 'a', target: 'missing' }] } }),
    (error) => error instanceof ShareStoreError && error.code === 'invalid_canvas',
  );
});

test('an already-open v17 page can share without rewriting its archive or version metadata', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-share-open-page-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const canvas = { ...CANVAS, version: 17, nodes: CANVAS.nodes.map((node) => ({
    ...node, data: { ...node.data, settlement: 'all' },
  })) };
  const archive = JSON.stringify(canvas);
  const now = new Date('2026-11-04T00:00:00Z');
  const stored = await storeShare(root, { canvas }, now);
  const loaded = await readShare(root, stored.id, now);
  assert.equal(stored.version, 17);
  assert.equal(loaded.metadata.version, 17);
  assert.equal(loaded.archive, archive);
  assert.equal(await readFile(path.join(root, stored.id.slice(0, 2), stored.id, 'canvas.json'), 'utf8'), archive);
  assert.equal(JSON.stringify(canvas), archive, 'Sharing must not normalize or migrate the open page in place');
});

test('paused quantity links are rejected before writing any share, including nested and transported materials', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-share-paused-link-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const system = (id, nodes) => ({ id, position: { x: 0, y: 0 }, data: {
    kind: 'system', name: id, implementation: { nodes, edges: [], ports: [] },
  } });
  for (const version of [17, 18]) for (const transported of [false, true]) {
    const material = { id: 'linked', position: { x: 0, y: 0 }, data: {
      kind: 'material', materialId: 'Water',
      externalPort: { mode: 'reference', dir: 'in', nodeId: 'source', metric: 'inflow', factor: 1 },
      ...(transported ? { transport: { channel: 'blue', role: 'withdraw' } } : {}),
    } };
    for (const nodes of [[material], [system('outer', [material])], [system('outer', [system('inner', [material])])]]) {
      const canvas = { ...CANVAS, version, nodes, edges: [] };
      const original = JSON.stringify(canvas);
      await assert.rejects(storeShare(root, { canvas }), error => error instanceof ShareStoreError
        && error.code === 'invalid_canvas' && error.message === '数量关联实验已暂停，请先解除关联再分享');
      assert.equal(JSON.stringify(canvas), original);
    }
  }
  assert.deepEqual(await readdir(root), []);
});

test('system sharing counts each owner once and validates nested port references', () => {
  const system = (id, implementation) => ({
    id, position: { x: 200, y: 0 }, data: { kind: 'system', name: id, implementation },
  });
  const port = (id) => ({ id, materialNodeId: 'a', direction: 'input', position: { x: 0, y: 0 } });
  const canvas = {
    ...CANVAS,
    nodes: [CANVAS.nodes[0], system('outer', {
      ports: [port('outer-port')], edges: [],
      nodes: [system('inner', {
        ports: [port('inner-port')],
        nodes: [{ id: 'process', position: { x: 0, y: 0 }, data: { kind: 'process', processId: 'test' } }],
        edges: [{ id: 'input', source: 'a', target: 'process' }],
      })],
    })],
    edges: [],
  };
  const result = validateSharePayload({ canvas });
  assert.equal(result.nodeCount, 4);
  assert.equal(result.edgeCount, 1);
  for (const invalidate of [
    (copy) => { copy.nodes[1].data.implementation.ports[0].materialNodeId = 'missing'; },
    (copy) => { copy.nodes[1].data.implementation.ports[0].externalPort = { mode: 'balance', dir: 'in' }; },
    (copy) => { copy.nodes[1].data.implementation.ports[0].transport = { channel: 'blue' }; },
    (copy) => { copy.nodes[1].data.implementation.nodes.push(copy.nodes[0]); },
    (copy) => { copy.nodes[1].data.implementation.nodes[0].data.implementation.ports[0].id = 'outer-port'; },
    (copy) => { copy.edges.push({ id: 'visual', source: 'a', target: 'outer' }); },
  ]) {
    const copy = structuredClone(canvas);
    invalidate(copy);
    assert.throws(() => validateSharePayload({ canvas: copy }),
      (error) => error instanceof ShareStoreError && error.code === 'invalid_canvas');
  }
});

const transportNode = (id, extra = {}, materialId = 'Water') => ({
  id, position: { x: 0, y: 0 },
  data: { kind: 'material', materialId, transport: { channel: 'blue', role: 'deposit' }, ...extra },
});
const transportCanvas = (nodes) => ({ ...CANVAS, nodes, edges: [] });
const invalidCanvas = (callback) => assert.throws(callback,
  (error) => error instanceof ShareStoreError && error.code === 'invalid_canvas');

test('directed transport and priorities stay orthogonal to local pin and breakpoint conditions', () => {
  const canvas = transportCanvas([
    transportNode('breakpoint', { transport: { channel: 'blue', role: 'deposit', priority: 9 }, externalPort: { mode: 'balance', dir: 'out' } }),
    transportNode('pending', { transport: { channel: 'blue', priority: 4 } }),
    transportNode('input', { transport: { channel: 'blue', role: 'withdraw', priority: 1 }, externalPort: { mode: 'pin', value: -5 } }, 'Oxygen'),
  ]);
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
  assert.equal(canvas.nodes[1].data.transport.role, undefined, 'an unresolved historical direction remains unresolved');
  assert.equal(canvas.nodes[1].data.externalPort, undefined, 'membership adds no boundary');
});

test('current shares reject legacy pool roles and malformed transport fields', () => {
  for (const transport of [null, 'blue', [], {}, { channel: '' }, { channel: ' ' }, { channel: 3 },
    { channel: 'x'.repeat(129) }, { channel: 'a\nb' }, { channel: 'blue', role: 'both' }, { channel: 'blue', role: null },
    { channel: 'blue', priority: 0 }, { channel: 'blue', priority: 10 }, { channel: 'blue', priority: 1.5 },
    { channel: 'blue', priority: '9' }, { channel: 'blue', priority: null }, { channel: 'blue', other: true }]) {
    invalidCanvas(() => validateSharePayload({ canvas: transportCanvas([transportNode('bad', { transport })]) }));
  }
  invalidCanvas(() => validateSharePayload({ canvas: transportCanvas([
    transportNode('legacy', { transport: undefined, externalPort: { mode: 'pool', role: 'deposit', pool: 'blue' } }),
  ]) }));
  invalidCanvas(() => validateSharePayload({ canvas: transportCanvas([
    { id: 'process', position: { x: 0, y: 0 }, data: { kind: 'process', processId: 'test', transport: { channel: 'blue' } } },
  ]) }));
  assert.doesNotThrow(() => validateSharePayload({ canvas: transportCanvas([
    transportNode('limit', { transport: { channel: 'x'.repeat(128) } }),
  ]) }));
});

test('same-channel local boundaries and temperatures are preserved independently in either node order', () => {
  for (const [left, right] of [
    [{ externalPort: { mode: 'pin', value: 1 } }, { externalPort: { mode: 'pin', value: 2 } }],
    [{ externalPort: { mode: 'pin', value: 1 } }, { externalPort: { mode: 'balance' } }],
    [{ externalPort: { mode: 'balance', dir: 'out' } }, { externalPort: { mode: 'balance', dir: 'in' } }],
    [{ temperature: { mode: 'fixed', valueC: 20 } }, { temperature: { mode: 'fixed', valueC: 21 } }],
    [{ temperature: { mode: 'variable', variableName: 'T1' } }, { temperature: { mode: 'variable', variableName: 'T2' } }],
  ]) {
    const canvas = transportCanvas([transportNode('first', left), transportNode('second', right)]);
    assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
    const reversed = { ...canvas, nodes: [...canvas.nodes].reverse() };
    assert.deepEqual(JSON.parse(validateSharePayload({ canvas: reversed }).archive), reversed);
  }
  const sameRawDifferentSource = transportCanvas([100, 100 + 2 ** -46].map((displayValue, index) => transportNode(`source-${index}`, {
    externalPort: { mode: 'pin', value: 166.66666666666669, source: { schemaVersion: 1, materialId: 'Water', unit: 'kg', displayValue } },
  })));
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: sameRawDifferentSource }).archive), sameRawDifferentSource);
});

test('identical and absent local conditions are neither deduplicated nor broadcast in snapshots', () => {
  const canvas = transportCanvas([
    transportNode('owner', { externalPort: { mode: 'balance' }, temperature: { mode: 'fixed', valueC: 20 } }),
    transportNode('same', { externalPort: { mode: 'balance', dir: 'out', priority: 9 }, temperature: { mode: 'solve' } }),
    transportNode('unset'),
  ]);
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
});

test('local temperature variable names and legacy IDs remain unchanged rather than being merged by channel', () => {
  for (const [left, right] of [
    [{ variableId: 'old-a', variableName: ' T回 ' }, { variableId: 'old-b', variableName: 'T回' }],
    [{ variableId: 'old-a', variableName: 'Te\u0301' }, { variableId: 'old-b', variableName: 'Té' }],
    [{ variableId: 'old-a', variableName: 'T\u200b1' }, { variableId: 'old-b', variableName: 'T1' }],
    [{ variableId: 'old-a', variableName: 'abcdefghijklX' }, { variableId: 'old-b', variableName: 'abcdefghijklY' }],
    [{ variableId: 'unnamed' }, { variableId: 'unnamed' }],
  ]) {
    const canvas = transportCanvas([
      transportNode('left', { temperature: { mode: 'variable', ...left } }),
      transportNode('right', { temperature: { mode: 'variable', ...right } }),
    ]);
    assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
  }
  for (const [left, right] of [
    [{ variableId: 'same-id', variableName: 'T1' }, { variableId: 'same-id', variableName: 'T2' }],
    [{ variableId: 'unnamed-a' }, { variableId: 'unnamed-b' }],
  ]) {
    const canvas = transportCanvas([
      transportNode('left', { temperature: { mode: 'variable', ...left } }),
      transportNode('right', { temperature: { mode: 'variable', ...right } }),
    ]);
    assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
  }
});

test('channel spelling, different materials and primary elements remain independent archive facts', () => {
  const colored = transportCanvas([
    transportNode('upper', { transport: { channel: ' #AA22BB ' }, externalPort: { mode: 'pin', value: 1 } }),
    transportNode('lower', { transport: { channel: '#aa22bb' }, externalPort: { mode: 'pin', value: 2 } }),
  ]);
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas: colored }).archive), colored);
  const canvas = transportCanvas([
    transportNode('water', { externalPort: { mode: 'pin', value: 1 } }),
    transportNode('oxygen', { externalPort: { mode: 'pin', value: 2 } }, 'Oxygen'),
    transportNode('copper', { itemMaterial: { primaryElementId: 'Copper', source: 'recipe' }, externalPort: { mode: 'pin', value: 3 } }, 'PowerStationTools'),
    transportNode('iron', { itemMaterial: { primaryElementId: 'Iron', source: 'recipe' }, externalPort: { mode: 'pin', value: 4 } }, 'PowerStationTools'),
  ]);
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
});

test('separate system implementations retain their own local transport conditions', () => {
  const canvas = transportCanvas([
    transportNode('outside', { externalPort: { mode: 'pin', value: 1 } }),
    { id: 'system', position: { x: 0, y: 0 }, data: { kind: 'system', name: 'system', implementation: {
      nodes: [transportNode('inside', { externalPort: { mode: 'pin', value: 2 } })], edges: [], ports: [],
    } } },
  ]);
  assert.deepEqual(JSON.parse(validateSharePayload({ canvas }).archive), canvas);
});

test('removing cross-node equality checks does not accept malformed local conditions', () => {
  for (const condition of [
    { externalPort: 'pin' }, { externalPort: { mode: 'pin', value: null } },
    { externalPort: { mode: 'balance', dir: 'both' } },
    { temperature: { mode: 'fixed', valueC: null } }, { temperature: { mode: 'variable' } },
  ]) invalidCanvas(() => validateSharePayload({ canvas: transportCanvas([transportNode('bad-local', condition)]) }));
});

test('historic transport and v15 operating-mode archives remain immutable for client-side migration', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-share-legacy-test-'));
  const now = new Date('2026-08-31T00:00:00.000Z');
  try {
    for (const version of [7, 8, 9, 15]) {
      const stored = await storeShare(root, { canvas: CANVAS }, now);
      const legacy = transportCanvas([transportNode('legacy', version === 9 ? {
        transport: { channel: 'blue' }, externalPort: { mode: 'pin', value: 1 },
      } : { transport: undefined, externalPort: { mode: 'pool', role: 'deposit', pool: 'blue', priority: 9 } })]);
      if (version === 15) {
        legacy.nodes = [{ id: 'process', position: { x: 0, y: 0 }, data: {
          kind: 'process', processId: 'b:Electrolyzer#0', count: 2, pinned: true, mode: 'cap',
        } }];
        legacy.edges = [];
      }
      legacy.version = version;
      const archive = JSON.stringify(legacy);
      const dir = path.join(root, stored.id.slice(0, 2), stored.id);
      await writeFile(path.join(dir, 'canvas.json'), archive);
      await writeFile(path.join(dir, 'share.json'), JSON.stringify({ ...stored, version }));
      const loaded = await readShare(root, stored.id, now);
      assert.equal(loaded.metadata.version, version);
      assert.equal(loaded.archive, archive);
      assert.equal(await readFile(path.join(dir, 'canvas.json'), 'utf8'), archive);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('storeShare writes an immutable snapshot and readShare returns it before expiry', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-share-test-'));
  const now = new Date('2026-08-06T08:00:00.000Z');
  try {
    const stored = await storeShare(root, { canvas: CANVAS }, now);
    assert.match(stored.id, /^[A-Za-z0-9_-]{22}$/u);
    assert.equal(stored.createdAt, now.toISOString());
    assert.equal(stored.expiresAt, new Date(now.getTime() + SHARE_RETENTION_MS).toISOString());
    assert.equal(stored.nodeCount, 2);
    assert.equal(stored.edgeCount, 1);
    assert.equal(stored.version, SHARE_CANVAS_VERSION);

    const entryDir = path.join(root, stored.id.slice(0, 2), stored.id);
    assert.deepEqual(JSON.parse(await readFile(path.join(entryDir, 'canvas.json'), 'utf8')), CANVAS);
    const loaded = await readShare(root, stored.id, new Date(now.getTime() + 1_000));
    assert.equal(loaded.metadata.id, stored.id);
    assert.deepEqual(JSON.parse(loaded.archive), CANVAS);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('readShare distinguishes missing, malformed and expired links', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-share-test-'));
  const now = new Date('2026-08-06T08:00:00.000Z');
  try {
    await assert.rejects(
      readShare(root, '../invalid', now),
      (error) => error instanceof ShareStoreError && error.status === 404,
    );
    const stored = await storeShare(root, { canvas: CANVAS }, now);
    await assert.rejects(
      readShare(root, stored.id, new Date(now.getTime() + SHARE_RETENTION_MS)),
      (error) => error instanceof ShareStoreError && error.code === 'share_expired' && error.status === 410,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('pruneExpiredShares removes expired snapshots but preserves live ones', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-share-test-'));
  const old = new Date('2025-01-01T00:00:00.000Z');
  const recent = new Date('2026-08-06T00:00:00.000Z');
  const now = new Date('2026-08-06T08:00:00.000Z');
  try {
    const expired = await storeShare(root, { canvas: CANVAS }, old);
    const live = await storeShare(root, { canvas: CANVAS }, recent);
    assert.equal(await pruneExpiredShares(root, now), 1);
    await assert.rejects(readShare(root, expired.id, now), (error) => error.status === 404);
    assert.equal((await readShare(root, live.id, now)).metadata.id, live.id);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
