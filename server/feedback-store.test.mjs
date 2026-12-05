import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  FeedbackValidationError,
  storeFeedback,
  validateFeedbackPayload,
} from './feedback-store.mjs';

const ONE_PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const CANVAS = JSON.stringify({
  format: 'oni-canvas',
  version: 6,
  nodes: [],
  edges: [],
  moduleLabels: {},
});

test('validateFeedbackPayload normalizes a valid feedback entry', () => {
  const result = validateFeedbackPayload({
    message: '  连线没有更新  ',
    images: [{ name: 'screen.png', dataUrl: ONE_PIXEL_PNG }],
    archive: CANVAS,
    context: { page: 'http://localhost:5173/' },
  });
  assert.equal(result.message, '连线没有更新');
  assert.equal(result.images.length, 1);
  assert.equal(result.images[0].mimeType, 'image/png');
  assert.equal(result.archive, CANVAS);
});

test('validateFeedbackPayload rejects content masquerading as an image', () => {
  assert.throws(
    () => validateFeedbackPayload({
      message: '图片异常',
      images: [{ name: 'fake.png', dataUrl: 'data:image/png;base64,aGVsbG8=' }],
    }),
    (error) => error instanceof FeedbackValidationError && /内容与格式不匹配/.test(error.message),
  );
});

test('storeFeedback writes metadata, images and the optional canvas atomically', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-feedback-test-'));
  try {
    const now = new Date('2026-07-21T08:09:10.000Z');
    const stored = await storeFeedback(root, {
      message: '计算结果和预期不同',
      images: [{ name: 'result.png', dataUrl: ONE_PIXEL_PNG }],
      archive: CANVAS,
      context: { viewport: '1440x900@2', language: 'zh-CN' },
    }, now);
    const entryDir = path.join(root, '2026-07', stored.id);
    const metadata = JSON.parse(await readFile(path.join(entryDir, 'feedback.json'), 'utf8'));
    assert.equal(metadata.message, '计算结果和预期不同');
    assert.equal(metadata.canvasStored, true);
    assert.equal(metadata.images[0].originalName, 'result.png');
    assert.equal((await stat(path.join(entryDir, 'image-1.png'))).isFile(), true);
    assert.equal(await readFile(path.join(entryDir, 'canvas.json'), 'utf8'), CANVAS);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
