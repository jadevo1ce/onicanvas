import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { decodeCanvasDocument } from '../src/persistence/canvasDocument';
import { countCanvasContents } from '../src/shareLink';
import { useStore } from '../src/store';
import { SHOWCASE_SLUG_PATTERN } from '../server/showcase-store.mjs';
import { validateSharePayload } from '../server/share-store.mjs';

// Use the application's real import/export and solver, never just change the file version.
const { values } = parseArgs({ options: {
  manifest: { type: 'string', default: 'showcase/manifest.json' },
  'out-dir': { type: 'string', default: 'output/showcase-prepared' },
} });
const manifestPath = path.resolve(values.manifest!);
const outputDirectory = path.resolve(values['out-dir']!);
if (outputDirectory === path.dirname(manifestPath)) throw new Error('Generated copies must not overwrite the source showcase directory.');
const entries = JSON.parse(await readFile(manifestPath, 'utf8'));
if (!Array.isArray(entries) || entries.length === 0) throw new Error('Showcase manifest must contain entries.');
const slugs = new Set<string>();
const prepared: { slug: string; title: string; file: string; archive: string }[] = [];
useStore.getState().setAutoSolve(false);

for (const entry of entries) {
  if (!entry || typeof entry.slug !== 'string' || !SHOWCASE_SLUG_PATTERN.test(entry.slug)
    || entry.slug.length > 64 || slugs.has(entry.slug) || typeof entry.title !== 'string' || !entry.title.trim()
    || typeof entry.file !== 'string' || path.basename(entry.file) !== entry.file || !entry.file.endsWith('.json')) {
    throw new Error('Invalid or duplicate showcase manifest entry.');
  }
  slugs.add(entry.slug);
  const original = await readFile(path.join(path.dirname(manifestPath), entry.file), 'utf8');
  const decoded = decodeCanvasDocument(original);
  if (decoded.migration?.unresolvedTransportNodeIds.length) throw new Error(`${entry.title}: transport direction needs manual configuration.`);
  useStore.getState().resetCanvas();
  useStore.getState().importCanvas(original);
  useStore.getState().calculateNow();
  const state = useStore.getState();
  if (state.conflict || state.solveIncomplete || state.solveTrace.status !== 'determined') {
    throw new Error(`${entry.title}: calculation is not fully determined. ${JSON.stringify({ status: state.solveTrace.status, conflict: state.conflict, incomplete: state.solveIncomplete, undetermined: state.undetermined })}`);
  }
  const archive = state.exportCanvas();
  const canvas = JSON.parse(archive);
  validateSharePayload({ canvas });
  // Confirm that the exact current-version artifact also imports and solves independently.
  useStore.getState().resetCanvas();
  useStore.getState().importCanvas(archive);
  useStore.getState().calculateNow();
  if (useStore.getState().solveTrace.status !== 'determined' || useStore.getState().conflict || useStore.getState().solveIncomplete) {
    throw new Error(`${entry.title}: exported artifact did not solve on reimport.`);
  }
  const before = countCanvasContents(decoded);
  const after = countCanvasContents(canvas);
  if (before.nodeCount !== after.nodeCount || before.edgeCount !== after.edgeCount) {
    throw new Error(`${entry.title}: importing changed graph contents; inspect before publishing. ${JSON.stringify({ before, after })}`);
  }
  console.log(JSON.stringify({ title: entry.title, slug: entry.slug, version: canvas.version, ...after, status: 'determined' }));
  prepared.push({ slug: entry.slug, title: entry.title, file: `${entry.slug}.json`, archive });
}

// Write generated copies only after every example has passed. Original saves stay untouched.
await mkdir(outputDirectory, { recursive: true });
for (const entry of prepared) await writeFile(path.join(outputDirectory, entry.file), entry.archive);
await writeFile(path.join(outputDirectory, 'manifest.json'), `${JSON.stringify(prepared.map(({ archive, ...entry }) => entry), null, 2)}\n`);
console.log(`Prepared ${prepared.length} verified showcases in ${outputDirectory}`);
