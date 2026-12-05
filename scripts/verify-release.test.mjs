import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const verifier = fileURLToPath(new URL('./verify-release.mjs', import.meta.url));
const documentPath = '/docs/static-ui/releases/example-hash/static-ui/diagram/index.html';
const examplePath = '/docs/static-ui/releases/example-hash/examples/diagram.canvas.json';

async function releaseServer(t, override = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-release-verifier-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = new Map([
    ['/index.html', { type: 'text/html; charset=utf-8', body: '<html>application</html>', cache: 'no-cache' }],
    ['/assets/app.js', { type: 'text/javascript', body: 'export const app = 1;', cache: 'public, max-age=31536000, immutable' }],
    [documentPath, { type: 'text/html; charset=utf-8', body: '<html>diagram</html>', cache: 'no-cache' }],
    [examplePath, { type: 'application/json', body: '{"format":"oni-canvas"}', cache: 'public, max-age=3600' }],
    ['/docs/static-ui/releases/example-hash/static-ui/runtime.css', { type: 'text/css', body: '.diagram{}', cache: 'public, max-age=3600' }],
  ]);
  for (const [name, file] of files) {
    const filename = path.join(root, 'dist', name);
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, file.body);
  }
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname === '/api/health') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end('{"ok":true}');
      return;
    }
    const name = pathname === '/' || pathname === '/c/burger' ? '/index.html' : pathname;
    const file = files.get(name);
    if (!file) { response.writeHead(404); response.end(); return; }
    const served = { ...file, ...(name === documentPath ? override : {}) };
    response.writeHead(200, { 'Content-Type': served.type, 'Cache-Control': served.cache });
    response.end(served.body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return () => runFile(process.execPath, [verifier, root, `http://127.0.0.1:${server.address().port}`], { timeout: 15_000 });
}

test('release verifier includes versioned docs and examples with legacy cache headers', async t => {
  const run = await releaseServer(t);
  const result = JSON.parse((await run()).stdout);
  assert.equal(result.passed, true);
  assert.ok(result.checks.includes(documentPath));
  assert.ok(result.checks.includes(examplePath));
  assert.ok(result.checks.some(name => name.endsWith('/runtime.css')));
});

test('release verifier rejects documentation served with a non-HTML MIME type', async t => {
  const run = await releaseServer(t, { type: 'application/octet-stream' });
  await assert.rejects(run(), error => error.code !== 0 && /invalid HTML MIME type/.test(error.stderr));
});

test('release verifier rejects a successful SPA fallback in place of a documentation page', async t => {
  const run = await releaseServer(t, { body: '<html>application</html>' });
  await assert.rejects(run(), error => error.code !== 0 && /served bytes differ/.test(error.stderr));
});
