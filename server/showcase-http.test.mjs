import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { publishShowcase } from './showcase-store.mjs';
import { SHARE_CANVAS_VERSION, SHARE_RETENTION_MS } from './share-store.mjs';

test('showcase HTTP is read-only, uncached, and does not change ordinary share retention', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-showcase-http-'));
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const canvas = { format: 'oni-canvas', version: SHARE_CANVAS_VERSION, nodes: [
    { id: 'a', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } },
  ], edges: [], moduleLabels: {} };
  await publishShowcase(path.join(root, 'showcases'), { slug: 'oil', title: '原油裂化', canvas });
  const server = spawn(process.execPath, [fileURLToPath(new URL('./index.mjs', import.meta.url))], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), API_ONLY: '1',
      FEEDBACK_DATA_DIR: root, SHARE_DATA_DIR: path.join(root, 'shares'), SHOWCASE_DATA_DIR: path.join(root, 'showcases'),
      FEEDBACK_SMTP_HOST: '', FEEDBACK_ADMIN_USERNAME: '', FEEDBACK_ADMIN_PASSWORD: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.on('data', (chunk) => { output += chunk; });
  server.stderr.on('data', (chunk) => { output += chunk; });
  t.after(async () => {
    if (server.exitCode == null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
    await rm(root, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    ready = await fetch(`${origin}/api/health`).then((r) => r.ok, () => false);
    if (ready) break;
    if (server.exitCode != null) throw new Error(output);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert.ok(ready, output);
  const response = await fetch(`${origin}/api/showcases/oil`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('X-Share-Kind'), 'showcase');
  assert.equal(decodeURIComponent(response.headers.get('X-Share-Title')), '原油裂化');
  assert.equal(response.headers.get('X-Share-Expires-At'), null);
  assert.deepEqual(await response.json(), canvas);
  const head = await fetch(`${origin}/api/showcases/oil`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await fetch(`${origin}/api/showcases/oil`, { method })).status, 405);
  }
  assert.equal((await fetch(`${origin}/api/showcases/not-published`)).status, 404);
  assert.equal((await fetch(`${origin}/api/showcases/%2e%2e%2foil`)).status, 404);
  const changed = { ...canvas, moduleLabels: { a: 'new version' } };
  await publishShowcase(path.join(root, 'showcases'), { slug: 'oil', title: '原油裂化', canvas: changed });
  assert.deepEqual(await (await fetch(`${origin}/api/showcases/oil`)).json(), changed);
  const shared = await fetch(`${origin}/api/shares`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ canvas, permanent: true, kind: 'showcase', slug: 'oil', expiresAt: null }) });
  assert.equal(shared.status, 201);
  const metadata = await shared.json();
  assert.equal(Date.parse(metadata.expiresAt) - Date.parse(metadata.createdAt), SHARE_RETENTION_MS);
  assert.equal(metadata.slug, undefined);
  const normal = await fetch(`${origin}/api/shares/${metadata.id}`);
  assert.equal(normal.headers.get('X-Share-Expires-At'), metadata.expiresAt);
  assert.deepEqual(await normal.json(), canvas);
});
