import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { publishShowcase } from './showcase-store.mjs';

try {
  const { values } = parseArgs({ options: {
    dir: { type: 'string' }, file: { type: 'string' }, slug: { type: 'string' },
    title: { type: 'string' }, origin: { type: 'string', default: 'https://onicanvas.com' },
  } });
  if (!values.dir || !values.file || !values.slug || !values.title) {
    throw new Error('Usage: node server/publish-showcase.mjs --dir <showcase-data-dir> --file <current-version.json> --slug <stable-name> --title <title> [--origin <https://host>]');
  }
  const origin = new URL(values.origin);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Origin must be an HTTP(S) origin without credentials, path or query.');
  const canvas = JSON.parse(await readFile(values.file, 'utf8'));
  const metadata = await publishShowcase(values.dir, { slug: values.slug, title: values.title, canvas });
  console.log(JSON.stringify({ ...metadata, url: `${origin.origin}/c/${metadata.slug}` }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
