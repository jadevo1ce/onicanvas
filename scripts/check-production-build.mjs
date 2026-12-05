import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(path.join(root, 'release/production.json')));
async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(file));
    else if (entry.isFile()) files.push(file);
    else throw Error('Unexpected build entry: '+file);
  }
  return files;
}
const dist = path.join(root, 'dist');
const unexpected = (await walk(dist)).map(f => path.relative(dist, f).split(path.sep).join('/'))
  .filter(f => !Object.hasOwn(manifest.dist, f));
if (unexpected.length) throw Error('Unexpected build files: '+unexpected.slice(0,8).join(', '));
async function verifyFiles(base, files, label) {
  for (const [name, expected] of Object.entries(files)) {
    const actual = createHash('sha256').update(await readFile(path.join(base, name))).digest('hex');
    if (actual !== expected) throw Error(label + ' checksum mismatch: ' + name);
  }
}

// These two files carry the public repository URL and its current asset notice.
// Keep the production manifest hashes as the historical record.
const { 'package.json': oldPackage, 'THIRD_PARTY_ASSETS.md': oldNotice, ...service } = manifest.service;
const metadata = manifest.repositoryMetadata;
if (!oldPackage || !oldNotice || !metadata['package.json'] || !metadata['THIRD_PARTY_ASSETS.md']
    || Object.keys(metadata).length !== 2) throw Error('Incomplete repository metadata manifest');
await verifyFiles(dist, manifest.dist, 'Production');
await verifyFiles(root, service, 'Production');
await verifyFiles(root, metadata, 'Public repository');
console.log(`${manifest.release}: ${Object.keys(manifest.dist).length} build files and ${Object.keys(service).length} service inputs match production. Two public repository metadata files verified separately.`);
