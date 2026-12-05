import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  FeedbackAdminNotFoundError,
  feedbackAdminAuthorized,
  feedbackAdminConfigured,
  listFeedbackEntries,
  readFeedbackEntry,
  renderFeedbackDetail,
  renderFeedbackList,
  resolveFeedbackFile,
} from './feedback-admin.mjs';
import { storeFeedback } from './feedback-store.mjs';

const ONE_PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const CANVAS = JSON.stringify({ format: 'oni-canvas', version: 6, nodes: [], edges: [], moduleLabels: {} });

function requestWithCredentials(username, password) {
  return { headers: { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` } };
}

test('feedback admin requires exact Basic credentials', () => {
  assert.equal(feedbackAdminConfigured('admin', 'secret'), true);
  assert.equal(feedbackAdminConfigured('admin', ''), false);
  assert.equal(feedbackAdminAuthorized(requestWithCredentials('admin', 'secret'), 'admin', 'secret'), true);
  assert.equal(feedbackAdminAuthorized(requestWithCredentials('admin', 'wrong'), 'admin', 'secret'), false);
  assert.equal(feedbackAdminAuthorized({ headers: {} }, 'admin', 'secret'), false);
});

test('feedback admin lists entries, escapes content and exposes only stored attachments', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-feedback-admin-test-'));
  try {
    const older = await storeFeedback(root, {
      message: '<script>alert(1)</script>',
      images: [{ name: 'screen.png', dataUrl: ONE_PIXEL_PNG }],
      archive: CANVAS,
      context: { page: 'https://onicanvas.com/' },
    }, new Date('2026-07-20T01:00:00.000Z'));
    const newer = await storeFeedback(root, {
      message: '第二条反馈',
    }, new Date('2026-07-21T02:00:00.000Z'));

    const entries = await listFeedbackEntries(root);
    assert.deepEqual(entries.map((entry) => entry.id), [newer.id, older.id]);
    assert.equal((await readFeedbackEntry(root, older.id)).canvasStored, true);

    const listHtml = renderFeedbackList(entries);
    const detailHtml = renderFeedbackDetail(await readFeedbackEntry(root, older.id));
    assert.doesNotMatch(listHtml, /<script>alert/);
    assert.match(listHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(detailHtml, /下载 JSON 存档/);

    const image = await resolveFeedbackFile(root, older.id, 'image-1.png');
    assert.equal(image.mimeType, 'image/png');
    const canvas = await resolveFeedbackFile(root, older.id, 'canvas.json');
    assert.match(canvas.downloadName, new RegExp(older.id));
    await assert.rejects(
      resolveFeedbackFile(root, older.id, '../feedback.json'),
      (error) => error instanceof FeedbackAdminNotFoundError,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
