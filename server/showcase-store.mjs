import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ShareStoreError, validateSharePayload } from './share-store.mjs';

export const SHOWCASE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const REVISION_PATTERN = /^[0-9]{13}-[a-f0-9]{16}-[a-f0-9]{8}$/u;

function entryDirectory(rootDir, slug) {
  if (typeof slug !== 'string' || slug.length > 64 || !SHOWCASE_SLUG_PATTERN.test(slug)) {
    throw new ShareStoreError('share_not_found', '展示画布不存在', 404);
  }
  return path.join(path.resolve(rootDir), slug);
}

async function readCurrent(directory) {
  try {
    const pointer = JSON.parse(await readFile(path.join(directory, 'current.json'), 'utf8'));
    if (!REVISION_PATTERN.test(pointer?.revision)) throw new Error('Invalid showcase revision');
    const entry = JSON.parse(await readFile(path.join(directory, 'revisions', `${pointer.revision}.json`), 'utf8'));
    if (entry?.metadata?.revision !== pointer.revision) throw new Error('Mismatched showcase revision');
    return entry;
  } catch (error) {
    if (error?.code === 'ENOENT') throw new ShareStoreError('share_not_found', '展示画布不存在', 404);
    throw error;
  }
}

/** Filesystem-only publisher. No HTTP route imports or exposes this function. */
export async function publishShowcase(rootDir, { slug, title, canvas }, now = new Date()) {
  const directory = entryDirectory(rootDir, slug);
  if (typeof title !== 'string' || !title.trim() || title.length > 100 || /[\u0000-\u001f\u007f]/u.test(title)) {
    throw new ShareStoreError('invalid_showcase', '展示标题需要1–100字符且不能包含控制字符');
  }
  const validated = validateSharePayload({ canvas });
  const digest = createHash('sha256').update(validated.archive).digest('hex');
  const timestamp = now.toISOString();
  const lockDirectory = path.join(directory, '.publish-lock');
  await mkdir(path.join(directory, 'revisions'), { recursive: true });
  try {
    await mkdir(lockDirectory);
  } catch (error) {
    if (error?.code === 'EEXIST') throw new Error(`Showcase ${slug} is already being published; inspect its publish lock before retrying.`);
    throw error;
  }
  let temporaryPointer;
  try {
    let previous;
    try {
      previous = await readCurrent(directory);
    } catch (error) {
      // A broken pointer must not silently replace an existing publication.
      if (error?.status !== 404 || await readFile(path.join(directory, 'current.json')).then(() => true, (e) => {
        if (e.code === 'ENOENT') return false;
        throw e;
      })) throw error;
    }
    if (previous?.metadata.digest === digest && previous.metadata.title === title.trim()) return previous.metadata;
    const revision = `${now.getTime()}-${digest.slice(0, 16)}-${randomBytes(4).toString('hex')}`;
    const metadata = {
      kind: 'showcase', slug, title: title.trim(), revision, digest,
      createdAt: previous?.metadata.createdAt ?? timestamp,
      updatedAt: timestamp,
      expiresAt: null,
      version: canvas.version,
      bytes: validated.bytes,
      nodeCount: validated.nodeCount,
      edgeCount: validated.edgeCount,
    };
    // Keep immutable revisions, then atomically replace only the current pointer.
    await writeFile(path.join(directory, 'revisions', `${revision}.json`), JSON.stringify({ metadata, archive: validated.archive }), { flag: 'wx' });
    temporaryPointer = path.join(directory, `current-${randomBytes(8).toString('hex')}.pending`);
    await writeFile(temporaryPointer, `${JSON.stringify({ revision })}\n`, { flag: 'wx' });
    await rename(temporaryPointer, path.join(directory, 'current.json'));
    temporaryPointer = undefined;
    return metadata;
  } finally {
    if (temporaryPointer) await unlink(temporaryPointer).catch(() => undefined);
    await rmdir(lockDirectory);
  }
}

/** Retention is deliberately independent of ordinary user shares and their pruning. */
export async function readShowcase(rootDir, slug) {
  const { metadata, archive } = await readCurrent(entryDirectory(rootDir, slug));
  if (metadata?.kind !== 'showcase' || metadata.slug !== slug || metadata.expiresAt !== null
    || typeof metadata.title !== 'string' || typeof archive !== 'string'
    || createHash('sha256').update(archive).digest('hex') !== metadata.digest) {
    throw new Error('Invalid showcase snapshot');
  }
  return { metadata, archive };
}
