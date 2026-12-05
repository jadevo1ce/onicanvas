import { strict as assert } from 'node:assert';
import { materialMergeTarget, type MaterialMergeBody } from './materialMergeTarget';
const body = (id: string, x: number, y = 0, materialId = 'Sucrose'): MaterialMergeBody => ({
  id, materialId, rect: { x, y, width: 44, height: 56 },
});
assert.equal(materialMergeTarget('a', [body('a', 0), body('b', 380)]), undefined, 'Separated sugar bodies never merge');
assert.equal(materialMergeTarget('a', [body('a', 8), body('b', 380)]), undefined, 'A light drag is not an implicit merge');
assert.equal(materialMergeTarget('a', [body('a', 0), body('b', 43)]), undefined, 'A sliver of overlap is not deliberate placement');
assert.equal(materialMergeTarget('a', [body('a', 0), body('b', 20)]), 'b');
assert.equal(materialMergeTarget('a', [body('a', 0), body('b', 0, 0, 'Water')]), undefined);
assert.equal(materialMergeTarget('a', [body('a', 0), body('b', 20), body('c', 2)]), 'c', 'Choose the strongest overlap');
assert.equal(materialMergeTarget('a', [body('b', 0)]), undefined, 'Missing measurements must not create a target');
for (const zoom of [0.1, 0.31, 1, 4]) {
  const scaled = [body('a', 0), body('b', 20)].map(item => ({ ...item, rect: {
    x: item.rect.x * zoom + 500, y: item.rect.y * zoom + 120,
    width: item.rect.width * zoom, height: item.rect.height * zoom,
  } }));
  assert.equal(materialMergeTarget('a', scaled), 'b', `Zoom ${zoom} preserves the visual drop target`);
}
console.log('Visible material bodies: separated/light drags, deliberate overlap, identity, target ranking and zoom passed.');
