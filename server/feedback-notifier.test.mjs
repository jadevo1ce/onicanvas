import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildFeedbackNotification,
  createFeedbackNotifier,
  feedbackNotificationConfig,
  queueFeedbackNotification,
} from './feedback-notifier.mjs';
import { storeFeedback } from './feedback-store.mjs';

const ENV = {
  FEEDBACK_SMTP_HOST: 'smtp.example.com',
  FEEDBACK_SMTP_PORT: '465',
  FEEDBACK_SMTP_USER: 'feedback@example.com',
  FEEDBACK_SMTP_PASSWORD: 'smtp-secret',
  FEEDBACK_NOTIFY_FROM: 'feedback@example.com',
  FEEDBACK_NOTIFY_TO: 'owner@example.com',
  FEEDBACK_ADMIN_BASE_URL: 'https://onicanvas.com',
};

test('feedback notification config is optional but rejects partial settings', () => {
  assert.equal(feedbackNotificationConfig({}), null);
  assert.throws(() => feedbackNotificationConfig({ FEEDBACK_SMTP_HOST: 'smtp.example.com' }), /配置不完整/);
  assert.equal(feedbackNotificationConfig(ENV).secure, true);
});

test('notification email contains a summary and protected detail link', () => {
  const message = buildFeedbackNotification({
    id: '20260721080910-1234abcd',
    submittedAt: '2026-07-21T08:09:10.000Z',
    message: '连线计算结果不对',
    images: [{ filename: 'image-1.png' }],
    canvasStored: true,
  }, 'https://onicanvas.com');
  assert.match(message.subject, /新反馈/);
  assert.match(message.text, /1 张图片、画布存档/);
  assert.match(message.text, /https:\/\/onicanvas\.com\/feedback-admin\/20260721080910-1234abcd/);
});

test('notifier sends queued feedback and records a durable sent state', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oni-feedback-notifier-test-'));
  const sent = [];
  const transport = {
    async sendMail(message) {
      sent.push(message);
      return { messageId: 'test-message-id' };
    },
    close() {},
  };
  try {
    const stored = await storeFeedback(root, { message: '需要检查的数据' }, new Date('2026-07-21T08:09:10.000Z'));
    await queueFeedbackNotification(root, stored, new Date('2026-07-21T08:09:11.000Z'));
    const notifier = createFeedbackNotifier({ rootDir: root, env: ENV, transport, logger: { info() {}, error() {} } });
    await notifier.drain();

    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'owner@example.com');
    const statePath = path.join(root, '2026-07', stored.id, 'notification.json');
    const state = JSON.parse(await readFile(statePath, 'utf8'));
    assert.equal(state.status, 'sent');
    assert.equal(state.messageId, 'test-message-id');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
