import { DOCUMENT_IDS, documentationHash, parseDocumentationHash } from './documentRoutes';

const equal = (actual: unknown, expected: unknown) => {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
};

for (const documentId of DOCUMENT_IDS) {
  equal(parseDocumentationHash(documentationHash(documentId)), documentId);
  equal(parseDocumentationHash(documentationHash(documentId), 'quick-start-mobile'), documentId);
}
equal(parseDocumentationHash('#quick-start'), 'quick-start-desktop');
equal(parseDocumentationHash('#quick-start', 'quick-start-mobile'), 'quick-start-mobile');
for (const hash of ['', '#other', '#docs/unknown', '#docs/balance-breakpoint/extra', '#docs/']) {
  equal(parseDocumentationHash(hash), null);
}
console.log('✅ 文档独立链接及旧入口兼容检查通过');
