export const DOCUMENT_IDS = [
  'quick-start-desktop',
  'quick-start-mobile',
  'balance-breakpoint',
  'process-all',
  'ignored-ports',
] as const;

export type DocumentId = typeof DOCUMENT_IDS[number];

export function preferredQuickStartDocument(): DocumentId {
  if (typeof window === 'undefined') return 'quick-start-desktop';
  const narrow = window.matchMedia('(max-width: 767px)').matches;
  const coarseOnly = window.matchMedia('(pointer: coarse)').matches
    && !window.matchMedia('(any-pointer: fine)').matches;
  return narrow || coarseOnly ? 'quick-start-mobile' : 'quick-start-desktop';
}

export function documentationHash(id: DocumentId): string {
  return `#docs/${id}`;
}

/** The old entry remains device-aware; explicit document links always keep their target. */
export function parseDocumentationHash(hash: string, legacyDocument: DocumentId = 'quick-start-desktop'): DocumentId | null {
  if (hash === '#quick-start') return legacyDocument;
  return DOCUMENT_IDS.find((id) => hash === documentationHash(id)) ?? null;
}
