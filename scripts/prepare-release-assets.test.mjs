import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { prepareReleaseAssets } from './prepare-release-assets.mjs';

async function releases(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-release-assets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dirs = ['current', 'next'].map(name => path.join(root, name));
  for (const dir of dirs) {
    await mkdir(path.join(dir, 'dist/assets/chunks'), { recursive: true });
    await writeFile(path.join(dir, 'dist/index.html'), path.basename(dir));
  }
  await writeFile(path.join(dirs[0], 'dist/assets/old.js'), 'old worker');
  await writeFile(path.join(dirs[1], 'dist/assets/chunks/new.js'), 'new worker');
  return dirs;
}

test('preflight is read-only; both release directions retain exact assets and unchanged HTML', async t => {
  const [current, next] = await releases(t);
  const plan = await prepareReleaseAssets(current, next, { check: true });
  assert.deepEqual(plan.addedToCurrent, [path.join('assets', 'chunks', 'new.js')]);
  assert.deepEqual(plan.addedToNext, [path.join('assets', 'old.js')]);
  await assert.rejects(readFile(path.join(current, 'dist/assets/chunks/new.js')), { code: 'ENOENT' });
  await prepareReleaseAssets(current, next);
  for (const dir of [current, next]) {
    assert.equal(await readFile(path.join(dir, 'dist/assets/old.js'), 'utf8'), 'old worker');
    assert.equal(await readFile(path.join(dir, 'dist/assets/chunks/new.js'), 'utf8'), 'new worker');
    assert.equal(await readFile(path.join(dir, 'dist/index.html'), 'utf8'), path.basename(dir));
  }
  assert.deepEqual(await prepareReleaseAssets(current, next), { check: false, addedToCurrent: [], addedToNext: [] });
});

test('same URL with different bytes aborts before copying any new files', async t => {
  const [current, next] = await releases(t);
  await writeFile(path.join(next, 'dist/assets/old.js'), 'different worker');
  await assert.rejects(prepareReleaseAssets(current, next), /Asset collision/);
  assert.deepEqual(await readdir(path.join(current, 'dist/assets/chunks')), []);
  assert.equal(await readFile(path.join(current, 'dist/assets/old.js'), 'utf8'), 'old worker');
});

test('symbolic assets and identical release directories are rejected', async t => {
  const [current, next] = await releases(t);
  await assert.rejects(prepareReleaseAssets(current, current), /must differ/);
  await symlink(path.join(current, 'dist/index.html'), path.join(next, 'dist/assets/leak.js'));
  await assert.rejects(prepareReleaseAssets(current, next), /symbolic asset/);
});

test('bundled licenses survive rollback and are checked for collisions before any copying', async t => {
  const [current, next] = await releases(t);
  await mkdir(path.join(next, 'dist/licenses'));
  await writeFile(path.join(next, 'dist/licenses/highs.txt'), 'solver license');
  await prepareReleaseAssets(current, next);
  assert.equal(await readFile(path.join(current, 'dist/licenses/highs.txt'), 'utf8'), 'solver license');
  await writeFile(path.join(next, 'dist/licenses/highs.txt'), 'different license');
  await writeFile(path.join(next, 'dist/assets/not-yet-copied.js'), 'candidate');
  await assert.rejects(prepareReleaseAssets(current, next), /Asset collision/);
  await assert.rejects(readFile(path.join(current, 'dist/assets/not-yet-copied.js')), { code: 'ENOENT' });
});

test('versioned documentation survives both directions without copying fixed docs or root HTML', async t => {
  const [current, next] = await releases(t);
  const snapshots = ['old-hash', 'new-hash'];
  for (const [index, dir] of [current, next].entries()) {
    const base = path.join(dir, 'dist/docs/static-ui/releases', snapshots[index]);
    await mkdir(path.join(base, 'static-ui/diagram'), { recursive: true });
    await mkdir(path.join(base, 'examples'));
    await writeFile(path.join(base, 'static-ui/diagram/index.html'), `${snapshots[index]} diagram`);
    await writeFile(path.join(base, 'static-ui/runtime.css'), `${snapshots[index]} css`);
    await writeFile(path.join(base, 'examples/diagram.canvas.json'), JSON.stringify({ snapshot: snapshots[index] }));
    await writeFile(path.join(dir, 'dist/docs/static-ui/fixed.html'), `${snapshots[index]} fixed`);
  }
  const plan = await prepareReleaseAssets(current, next, { check: true });
  assert.ok(plan.addedToCurrent.includes(path.join('docs/static-ui/releases/new-hash/static-ui/diagram/index.html')));
  assert.ok(plan.addedToNext.includes(path.join('docs/static-ui/releases/old-hash/examples/diagram.canvas.json')));
  await assert.rejects(readFile(path.join(current, 'dist/docs/static-ui/releases/new-hash/static-ui/runtime.css')), { code: 'ENOENT' });
  await prepareReleaseAssets(current, next);
  for (const [index, dir] of [current, next].entries()) {
    for (const snapshot of snapshots) {
      const base = path.join(dir, 'dist/docs/static-ui/releases', snapshot);
      assert.equal(await readFile(path.join(base, 'static-ui/diagram/index.html'), 'utf8'), `${snapshot} diagram`);
      assert.equal(await readFile(path.join(base, 'static-ui/runtime.css'), 'utf8'), `${snapshot} css`);
      assert.deepEqual(JSON.parse(await readFile(path.join(base, 'examples/diagram.canvas.json'), 'utf8')), { snapshot });
    }
    assert.equal(await readFile(path.join(dir, 'dist/docs/static-ui/fixed.html'), 'utf8'), `${snapshots[index]} fixed`);
    assert.equal(await readFile(path.join(dir, 'dist/index.html'), 'utf8'), path.basename(dir));
  }
  assert.deepEqual(await prepareReleaseAssets(current, next), { check: false, addedToCurrent: [], addedToNext: [] });
});

test('documentation snapshot collisions fail before any assets are copied', async t => {
  const [current, next] = await releases(t);
  for (const dir of [current, next]) {
    const base = path.join(dir, 'dist/docs/static-ui/releases/shared-hash');
    await mkdir(base, { recursive: true });
    await writeFile(path.join(base, 'index.html'), path.basename(dir));
  }
  await assert.rejects(prepareReleaseAssets(current, next), /Asset collision: .*docs/);
  await assert.rejects(readFile(path.join(current, 'dist/assets/chunks/new.js')), { code: 'ENOENT' });
});

test('documentation snapshot symbolic parents and children are rejected', async t => {
  for (const symbolicPath of ['docs', 'docs/static-ui', 'docs/static-ui/releases', 'docs/static-ui/releases/leak.html']) {
    const [current, next] = await releases(t);
    const destination = path.join(next, 'dist', symbolicPath);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(path.join(current, 'dist'), destination);
    await assert.rejects(prepareReleaseAssets(current, next), /symbolic asset/);
    await assert.rejects(readFile(path.join(current, 'dist/assets/chunks/new.js')), { code: 'ENOENT' });
  }
});
