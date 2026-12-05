// Kept independent of document decoding and the game catalog for locale bootstrapping.
// Already-open older bundles cannot be taught to stop writing their old key.
// Each schema therefore owns its writes; previous schemas are read-only migration
// sources, including the unversioned key used before this protection shipped.
export const CANVAS_PERSIST_VERSION = 22;
export const CANVAS_LEGACY_PERSIST_KEY = 'oni-canvas';
export const CANVAS_PERSIST_KEY = `oni-canvas-v${CANVAS_PERSIST_VERSION}`;
const FIRST_NAMESPACED_VERSION = 18;

export function readCanvasCache(storage: Pick<Storage, 'getItem'>): string | null {
  const current = storage.getItem(CANVAS_PERSIST_KEY);
  if (current != null) return current;
  for (let version = CANVAS_PERSIST_VERSION - 1; version >= FIRST_NAMESPACED_VERSION; version--) {
    const previous = storage.getItem(`oni-canvas-v${version}`);
    if (previous != null) return previous;
  }
  return storage.getItem(CANVAS_LEGACY_PERSIST_KEY);
}
