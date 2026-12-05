import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { publishShowcase, readShowcase } from './showcase-store.mjs';
import { SHARE_CANVAS_VERSION, SHARE_RETENTION_MS, pruneExpiredShares, storeShare } from './share-store.mjs';

export const CANVAS = { format: 'oni-canvas', version: SHARE_CANVAS_VERSION,
  nodes: [{ id: 'water', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }], edges: [], moduleLabels: {} };

async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'oni-showcase-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('showcase publication is permanent, idempotent and independent of share pruning', async (t) => {
  const root = await temporary(t);
  const dir = path.join(root, 'showcases');
  const now = new Date('2026-08-31T12:00:00Z');
  const input = { slug: 'raptor', title: '霸王鹦养殖', canvas: CANVAS };
  const first = await publishShowcase(dir, input, now);
  assert.equal(first.expiresAt, null);
  assert.equal(first.title, input.title);
  assert.deepEqual(await publishShowcase(dir, input, new Date('2027-01-01')), first);
  await storeShare(path.join(root, 'shares'), { canvas: CANVAS }, now);
  assert.equal(await pruneExpiredShares(path.join(root, 'shares'), new Date('2100-01-01')), 1);
  assert.deepEqual(JSON.parse((await readShowcase(dir, 'raptor')).archive), CANVAS);
  assert.equal((await readdir(path.join(dir, 'raptor/revisions'))).length, 1);
});

test('updating a stable showcase keeps the original revision and creation date', async (t) => {
  const root = await temporary(t);
  const first = await publishShowcase(root, { slug: 'oil', title: '原油裂化', canvas: CANVAS }, new Date('2026-08-31'));
  const canvas = { ...CANVAS, moduleLabels: { test: 'updated' } };
  const second = await publishShowcase(root, { slug: 'oil', title: '原油裂化更新', canvas }, new Date('2026-09-01'));
  assert.notEqual(first.revision, second.revision);
  assert.equal(first.createdAt, second.createdAt);
  assert.notEqual(first.updatedAt, second.updatedAt);
  assert.equal((await readShowcase(root, 'oil')).metadata.revision, second.revision);
  assert.deepEqual(JSON.parse((await readShowcase(root, 'oil')).archive), canvas);
  const original = JSON.parse(await readFile(path.join(root, 'oil/revisions', `${first.revision}.json`), 'utf8'));
  assert.deepEqual(JSON.parse(original.archive), CANVAS);
});

test('publishing rejects traversal, invalid titles and outdated archives before mutation', async (t) => {
  const root = await temporary(t);
  for (const slug of ['..', '../oil', '/tmp/test', '%2e%2e', 'Foo', 'foo--bar', 'x'.repeat(65)]) {
    await assert.rejects(publishShowcase(root, { slug, title: 'test', canvas: CANVAS }));
    await assert.rejects(readShowcase(root, slug));
  }
  for (const title of ['', ' ', 'bad\r\nheader', 'x'.repeat(101)]) {
    await assert.rejects(publishShowcase(root, { slug: 'oil', title, canvas: CANVAS }));
  }
  await assert.rejects(publishShowcase(root, { slug: 'oil', title: 'oil', canvas: { ...CANVAS, version: 7 } }));
  assert.deepEqual(await readdir(root), []);
});

test('showcase publication also rejects the paused quantity-link experiment before mutation', async (t) => {
  const root = await temporary(t);
  const canvas = { ...CANVAS, nodes: CANVAS.nodes.map(node => ({ ...node, data: {
    ...node.data, externalPort: { mode: 'reference', dir: 'in', nodeId: 'source', metric: 'inflow', factor: 1 },
  } })) };
  await assert.rejects(publishShowcase(root, { slug: 'linked', title: 'linked', canvas }), /数量关联实验已暂停/);
  assert.deepEqual(await readdir(root), []);
});

test('publication locking and corrupt pointers preserve the existing snapshot', async (t) => {
  const root = await temporary(t);
  const input = { slug: 'oil', title: 'oil', canvas: CANVAS };
  const first = await publishShowcase(root, input);
  await mkdir(path.join(root, 'oil/.publish-lock'));
  await assert.rejects(publishShowcase(root, input), /already being published/);
  assert.equal((await readShowcase(root, 'oil')).metadata.revision, first.revision);
  await rm(path.join(root, 'oil/.publish-lock'), { recursive: true });
  await writeFile(path.join(root, 'oil/current.json'), JSON.stringify({ revision: '../../other' }));
  await assert.rejects(readShowcase(root, 'oil'));
  await assert.rejects(publishShowcase(root, input));
  assert.equal((await readdir(path.join(root, 'oil/revisions'))).length, 1);
});

test('ordinary public share payload cannot opt into a permanent showcase', async (t) => {
  const root = await temporary(t);
  const now = new Date('2026-08-31');
  const metadata = await storeShare(root, { canvas: CANVAS, kind: 'showcase', permanent: true, expiresAt: null, slug: 'oil' }, now);
  assert.equal(metadata.expiresAt, new Date(now.getTime() + SHARE_RETENTION_MS).toISOString());
  assert.equal(metadata.slug, undefined);
});
