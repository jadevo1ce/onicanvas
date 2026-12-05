import { readFile, readdir, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const [directory, origin] = process.argv.slice(2);
if (!directory || !origin || process.argv.length !== 4) throw new Error('Usage: node scripts/verify-release.mjs RELEASE_DIRECTORY BASE_URL');
const base = new URL(origin);
if (!['http:', 'https:'].includes(base.protocol)) throw new Error('Expected HTTP(S) origin');
const root = path.resolve(directory, 'dist');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const checks = [];
const manifest = await readFile(path.resolve(directory, 'release-manifest.json'), 'utf8')
  .then(JSON.parse, error => { if (error.code === 'ENOENT') return null; throw error; });
if (manifest) {
  if (!manifest.dist || typeof manifest.dist !== 'object' || !manifest.dist['index.html']) throw new Error('Invalid release manifest');
  for (const [relative, expected] of Object.entries(manifest.dist)) {
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || hash(await readFile(file)) !== expected) throw new Error(`Manifest mismatch: ${relative}`);
  }
}
async function get(url) {
  const response = await fetch(new URL(url, base), { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (response.status !== 200) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}
const health = await get('/api/health');
if ((await health.json()).ok !== true || health.headers.get('cache-control') !== 'no-store') throw new Error('Health response or caching invalid');
checks.push('/api/health');
const html = await readFile(path.join(root, 'index.html'));
for (const route of ['/', '/c/burger']) {
  const response = await get(route);
  if (!response.headers.get('content-type')?.startsWith('text/html') || response.headers.get('cache-control') !== 'no-cache') throw new Error(`${route}: invalid HTML headers`);
  if (hash(Buffer.from(await response.arrayBuffer())) !== hash(html)) throw new Error(`${route}: served HTML does not match release`);
  checks.push(route);
}
async function assets(relative = 'assets', immutable = true) {
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const name = `${relative}/${entry.name}`;
    if (entry.isDirectory()) await assets(name, immutable);
    else if (entry.isFile()) {
      const response = await get(`/${name}`);
      if (immutable && !response.headers.get('cache-control')?.includes('immutable')) throw new Error(`${name}: missing immutable caching`);
      if (name.endsWith('.html') && !response.headers.get('content-type')?.startsWith('text/html')) throw new Error(`${name}: invalid HTML MIME type`);
      if (name.endsWith('.js') && !/javascript/.test(response.headers.get('content-type') || '')) throw new Error(`${name}: invalid JavaScript MIME type`);
      if (name.endsWith('.wasm') && response.headers.get('content-type') !== 'application/wasm') throw new Error(`${name}: invalid Wasm MIME type`);
      if (hash(Buffer.from(await response.arrayBuffer())) !== hash(await readFile(path.join(root, name)))) throw new Error(`${name}: served bytes differ`);
      checks.push(`/${name}`);
    } else throw new Error(`Unsupported asset: ${name}`);
  }
}
await assets();
const licenses = await lstat(path.join(root, 'licenses')).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
if (licenses) {
  if (!licenses.isDirectory()) throw new Error('Licenses must be a real directory');
  await assets('licenses', false);
}
// Documentation is content-versioned, but a rollback server may still send its
// previous no-cache/one-hour policy. Verify bytes and MIME without requiring a
// cache-header change in the old server.
const documentation = 'docs/static-ui/releases';
let hasDocumentation = true;
const parts = documentation.split('/');
for (let length = 1; length <= parts.length; length++) {
  const relative = parts.slice(0, length).join('/');
  const info = await lstat(path.join(root, relative)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (!info) { hasDocumentation = false; break; }
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Documentation must use real directories: ${relative}`);
}
if (hasDocumentation) await assets(documentation, false);
console.log(JSON.stringify({ origin: base.origin, passed: true, checks }, null, 2));
