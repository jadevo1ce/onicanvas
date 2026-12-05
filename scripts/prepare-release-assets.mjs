import { constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, readFile, readdir, realpath, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Keep immutable assets available in both directions: an already-open page may
// recreate its old Worker after deployment, or its new Worker after rollback.
// Include bundled-library licenses and versioned documentation snapshots.
// Root/fixed-path HTML, server code, configuration and persistent data are
// never copied here. Report paths are relative to dist/.
export async function prepareReleaseAssets(current, next, { check = false } = {}) {
  const roots = await Promise.all([current, next].map(async (dir) => {
    const root = await realpath(dir);
    await readFile(path.join(root, 'dist/index.html'));
    const dist = path.join(root, 'dist');
    if (!(await lstat(dist)).isDirectory()) throw new Error('Dist must be a real directory');
    const assets = path.join(dist, 'assets');
    if (!(await lstat(assets)).isDirectory()) throw new Error('Assets must be a real directory');
    return dist;
  }));
  if (roots[0] === roots[1]) throw new Error('Current and next releases must differ');
  async function inventory(root, relative = '') {
    const result = new Map();
    for (const name of await readdir(path.join(root, relative))) {
      const key = path.join(relative, name), file = path.join(root, key), info = await lstat(file);
      if (info.isSymbolicLink()) throw new Error(`Refusing symbolic asset: ${key}`);
      if (info.isDirectory()) for (const [k, v] of await inventory(root, key)) result.set(k, v);
      else if (info.isFile()) result.set(key, createHash('sha256').update(await readFile(file)).digest('hex'));
      else throw new Error(`Unsupported asset: ${key}`);
    }
    return result;
  }
  const maps = await Promise.all(roots.map(async root => {
    const result = await inventory(root, 'assets');
    for (const relative of ['licenses', 'docs/static-ui/releases']) {
      // Check ancestors too: lstat(releases) alone would follow a symbolic
      // docs/static-ui parent outside the release directory.
      const parts = relative.split('/');
      let present = true;
      for (let length = 1; length <= parts.length; length++) {
        const prefix = path.join(...parts.slice(0, length));
        const info = await lstat(path.join(root, prefix)).catch(error => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (!info) { present = false; break; }
        if (info.isSymbolicLink()) throw new Error(`Refusing symbolic asset: ${prefix}`);
        if (!info.isDirectory()) throw new Error(`Asset directory must be real: ${prefix}`);
      }
      if (present) for (const [key, hash] of await inventory(root, relative)) result.set(key, hash);
    }
    return result;
  }));
  // Check every collision before writing either release. An immutable URL must
  // never have different bytes, even if its name merely looks content-hashed.
  for (const [key, hash] of maps[0]) {
    if (maps[1].has(key) && maps[1].get(key) !== hash) throw new Error(`Asset collision: ${key}`);
  }
  const additions = [[], []];
  for (let target = 0; target < 2; target++) {
    for (const key of maps[1 - target].keys()) if (!maps[target].has(key)) additions[target].push(key);
  }
  if (!check) for (let target = 0; target < 2; target++) for (const key of additions[target]) {
    const destination = path.join(roots[target], key);
    await mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.${randomUUID()}.pending`;
    try {
      await copyFile(path.join(roots[1 - target], key), temporary, constants.COPYFILE_EXCL);
      // Publish a complete file without replacing an existing immutable URL.
      await link(temporary, destination);
    } finally {
      await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  return { check, addedToCurrent: additions[0], addedToNext: additions[1] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [current, next, option] = process.argv.slice(2);
  if (!current || !next || (option && option !== '--check') || process.argv.length > 5) {
    console.error('Usage: node scripts/prepare-release-assets.mjs CURRENT_RELEASE NEXT_RELEASE [--check]');
    process.exitCode = 1;
  } else {
    try { console.log(JSON.stringify(await prepareReleaseAssets(current, next, { check: option === '--check' }), null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
