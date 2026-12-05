import { strict as assert } from 'node:assert';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDocumentationSnapshot } from '../../../scripts/docs/document-assets';
import { documentationAssetUrl } from './documentationAssets';

const root = await mkdtemp(path.join(tmpdir(), 'oni-documentation-assets-'));
try {
  const original = '<link href="/docs/static-ui/runtime.css"><img src="/docs/static-ui/icon.webp"><a href="/docs/examples/demo.canvas.json">Try</a>';
  const binary = Buffer.from([0, 255, 192, 128, 254]);
  await mkdir(path.join(root, 'static-ui'), { recursive: true });
  await mkdir(path.join(root, 'examples'));
  await writeFile(path.join(root, 'static-ui/index.html'), original);
  await writeFile(path.join(root, 'static-ui/runtime.css'), 'body { background: url("/docs/static-ui/icon.webp"); }');
  await writeFile(path.join(root, 'static-ui/icon.webp'), binary);
  await writeFile(path.join(root, 'examples/demo.canvas.json'), '{"version":18,"nodes":[]}');
  const first = await createDocumentationSnapshot(root);
  const again = await createDocumentationSnapshot(root);
  assert.match(first.base, /^\/docs\/static-ui\/releases\/[a-f0-9]{24}$/);
  assert.deepEqual(again, first, 'Identical source files must preserve their immutable URLs and bytes');
  const find = (relative: string) => first.files.find(file => file.fileName === `${first.base.slice(1)}/${relative}`)!.source;
  assert.equal(find('static-ui/index.html').toString(), original.replaceAll('/docs/', `${first.base}/`));
  assert.ok(find('static-ui/runtime.css').toString().includes(`${first.base}/static-ui/icon.webp`));
  assert.deepEqual(find('static-ui/icon.webp'), binary, 'Binary assets are copied without UTF-8 rewriting');
  assert.equal(find('examples/demo.canvas.json').toString(), '{"version":18,"nodes":[]}');
  assert.equal(await readFile(path.join(root, 'static-ui/index.html'), 'utf8'), original,
    'Snapshot generation never rewrites public documentation or recursively imports generated releases');
  await writeFile(path.join(root, 'static-ui/runtime.css'), 'body { color: blue; }');
  const updated = await createDocumentationSnapshot(root);
  assert.notEqual(updated.base, first.base, 'A dependency change gives every page a new self-contained snapshot');
  assert.ok(updated.files.find(file => file.fileName.endsWith('/static-ui/index.html'))!.source.toString()
    .includes(`${updated.base}/static-ui/runtime.css`));
  await symlink(path.join(root, 'static-ui/index.html'), path.join(root, 'outside.html'));
  await assert.rejects(createDocumentationSnapshot(root), /symbolic links/);
  assert.equal(documentationAssetUrl('examples/demo.canvas.json'), '/docs/examples/demo.canvas.json',
    'Unbundled development and checks keep the ordinary public URL');
  console.log('Documentation snapshots: stable content URLs, dependency changes, self-contained references, binary/source preservation and development fallback passed.');
} finally {
  await rm(root, { recursive: true, force: true });
}
