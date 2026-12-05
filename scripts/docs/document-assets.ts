import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

type DocumentationFile = { relativePath: string; source: Buffer };
const textExtensions = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg']);

/** Snapshot only public/docs. The generated release directory exists in dist, never in this source tree. */
export async function createDocumentationSnapshot(directory: string) {
  const files: DocumentationFile[] = [];
  async function visit(relativeDirectory = '') {
    const entries = (await readdir(path.join(directory, relativeDirectory), { withFileTypes: true }))
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new Error(`Documentation snapshot cannot contain symbolic links: ${relativePath}`);
      if (entry.isDirectory()) await visit(relativePath);
      else if (entry.isFile()) files.push({ relativePath, source: await readFile(path.join(directory, relativePath)) });
      else throw new Error(`Unsupported documentation file: ${relativePath}`);
    }
  }
  await visit();
  const fingerprint = createHash('sha256').update(JSON.stringify([
    'oni-documentation-snapshot-v1',
    ...files.map(file => [file.relativePath, createHash('sha256').update(file.source).digest('hex')]),
  ])).digest('hex').slice(0, 24);
  // Keep the existing static-document iframe policy valid even on an older rollback server.
  const base = `/docs/static-ui/releases/${fingerprint}`;
  return {
    base,
    files: files.map(file => ({
      fileName: `${base.slice(1)}/${file.relativePath}`,
      source: textExtensions.has(path.extname(file.relativePath).toLowerCase())
        ? Buffer.from(file.source.toString('utf8').replaceAll('/docs/', `${base}/`)) : file.source,
    })),
  };
}
