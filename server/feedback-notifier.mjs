import { randomUUID } from 'node:crypto';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';

const FEEDBACK_ID_PATTERN = /^\d{14}-[0-9a-f]{8}$/;
const FEEDBACK_MONTH_PATTERN = /^\d{4}-\d{2}$/;
const NOTIFICATION_FILE = 'notification.json';
const DEFAULT_SCAN_INTERVAL_MS = 30_000;
const MAX_JOBS_PER_DRAIN = 20;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function feedbackNotificationConfig(env = process.env) {
  const host = text(env.FEEDBACK_SMTP_HOST);
  const user = text(env.FEEDBACK_SMTP_USER);
  const password = text(env.FEEDBACK_SMTP_PASSWORD);
  const from = text(env.FEEDBACK_NOTIFY_FROM) || user;
  const to = text(env.FEEDBACK_NOTIFY_TO);
  const adminBaseUrl = text(env.FEEDBACK_ADMIN_BASE_URL).replace(/\/$/, '');
  const configuredValues = [host, user, password, from, to, adminBaseUrl].filter(Boolean).length;
  if (configuredValues === 0) return null;
  if (configuredValues < 6) {
    throw new Error('邮件通知配置不完整，请检查 FEEDBACK_SMTP_*、FEEDBACK_NOTIFY_* 和 FEEDBACK_ADMIN_BASE_URL');
  }

  const parsedPort = Number.parseInt(env.FEEDBACK_SMTP_PORT || '465', 10);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error('FEEDBACK_SMTP_PORT 无效');
  }
  return {
    host,
    port: parsedPort,
    secure: parsedPort === 465,
    user,
    password,
    from,
    to,
    adminBaseUrl,
  };
}

function entryDir(rootDir, id) {
  if (!FEEDBACK_ID_PATTERN.test(id)) throw new Error('反馈编号无效');
  const root = path.resolve(rootDir);
  const month = `${id.slice(0, 4)}-${id.slice(4, 6)}`;
  const resolved = path.resolve(root, month, id);
  if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error('反馈目录无效');
  return resolved;
}

async function writeJsonAtomic(filePath, value) {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  await rename(temporary, filePath);
}

export async function queueFeedbackNotification(rootDir, metadata, now = new Date()) {
  const filePath = path.join(entryDir(rootDir, metadata.id), NOTIFICATION_FILE);
  const state = {
    status: 'pending',
    attempts: 0,
    queuedAt: now.toISOString(),
    nextAttemptAt: now.toISOString(),
  };
  try {
    await writeFile(filePath, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  return filePath;
}

export function buildFeedbackNotification(metadata, adminBaseUrl) {
  const detailUrl = `${adminBaseUrl}/feedback-admin/${encodeURIComponent(metadata.id)}`;
  const attachmentSummary = [
    metadata.images?.length ? `${metadata.images.length} 张图片` : '',
    metadata.canvasStored ? '画布存档' : '',
  ].filter(Boolean).join('、') || '无附件';
  const preview = String(metadata.message || '').replace(/\s+/g, ' ').slice(0, 80);
  return {
    subject: `[缺氧计算画布] 新反馈 ${metadata.id}${preview ? `：${preview}` : ''}`,
    text: [
      '缺氧计算画布收到一条新反馈。',
      '',
      `反馈编号：${metadata.id}`,
      `提交时间：${metadata.submittedAt || '未知'}`,
      `附件：${attachmentSummary}`,
      '',
      '问题描述：',
      String(metadata.message || ''),
      '',
      `查看详情：${detailUrl}`,
      '',
      '此邮件仅包含摘要，图片和画布存档仍保存在反馈服务器中。',
    ].join('\n'),
  };
}

async function findDueJobs(rootDir, now = new Date()) {
  let months;
  try {
    months = await readdir(path.resolve(rootDir), { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const jobs = [];
  const monthNames = months
    .filter((item) => item.isDirectory() && FEEDBACK_MONTH_PATTERN.test(item.name))
    .map((item) => item.name)
    .sort()
    .reverse();

  for (const month of monthNames) {
    const monthDir = path.join(path.resolve(rootDir), month);
    const children = await readdir(monthDir, { withFileTypes: true });
    const ids = children
      .filter((item) => item.isDirectory() && FEEDBACK_ID_PATTERN.test(item.name))
      .map((item) => item.name)
      .sort()
      .reverse();
    for (const id of ids) {
      const directory = path.join(monthDir, id);
      try {
        const state = JSON.parse(await readFile(path.join(directory, NOTIFICATION_FILE), 'utf8'));
        const dueAt = new Date(state.nextAttemptAt || 0);
        if (state.status === 'pending' && !Number.isNaN(dueAt.getTime()) && dueAt <= now) {
          jobs.push({ id, directory, state });
        }
      } catch (error) {
        if (error?.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      }
      if (jobs.length >= MAX_JOBS_PER_DRAIN) return jobs;
    }
  }
  return jobs;
}

function nextAttemptTime(attempts, now) {
  const delaySeconds = Math.min(3_600, 60 * (2 ** Math.min(attempts - 1, 6)));
  return new Date(now.getTime() + delaySeconds * 1_000).toISOString();
}

export function createFeedbackNotifier({
  rootDir,
  env = process.env,
  logger = console,
  transport,
  scanIntervalMs = DEFAULT_SCAN_INTERVAL_MS,
} = {}) {
  const config = feedbackNotificationConfig(env);
  if (!config) {
    return {
      enabled: false,
      start() {},
      stop() {},
      notifySoon() {},
      async drain() {},
    };
  }

  const mailer = transport || nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  let timer;
  let running = false;
  let queuedSoon = false;

  async function drain() {
    if (running) return;
    running = true;
    try {
      const jobs = await findDueJobs(rootDir);
      for (const job of jobs) {
        const now = new Date();
        const notificationPath = path.join(job.directory, NOTIFICATION_FILE);
        try {
          const metadata = JSON.parse(await readFile(path.join(job.directory, 'feedback.json'), 'utf8'));
          const message = buildFeedbackNotification(metadata, config.adminBaseUrl);
          const result = await mailer.sendMail({
            from: config.from,
            to: config.to,
            subject: message.subject,
            text: message.text,
          });
          await writeJsonAtomic(notificationPath, {
            ...job.state,
            status: 'sent',
            attempts: Number(job.state.attempts || 0) + 1,
            sentAt: now.toISOString(),
            messageId: typeof result?.messageId === 'string' ? result.messageId.slice(0, 300) : undefined,
          });
          logger.info(`[feedback-notifier] 已发送反馈通知：${job.id}`);
        } catch (error) {
          const attempts = Number(job.state.attempts || 0) + 1;
          await writeJsonAtomic(notificationPath, {
            ...job.state,
            status: 'pending',
            attempts,
            nextAttemptAt: nextAttemptTime(attempts, now),
            lastError: error instanceof Error ? error.message.slice(0, 500) : '未知错误',
          }).catch((writeError) => logger.error('[feedback-notifier] 无法更新重试状态', writeError));
          logger.error(`[feedback-notifier] 反馈通知发送失败，将稍后重试：${job.id}`);
        }
      }
    } finally {
      running = false;
    }
  }

  function notifySoon() {
    if (queuedSoon) return;
    queuedSoon = true;
    setTimeout(() => {
      queuedSoon = false;
      drain().catch((error) => logger.error('[feedback-notifier] 扫描失败', error));
    }, 0).unref();
  }

  return {
    enabled: true,
    start() {
      notifySoon();
      timer = setInterval(() => {
        drain().catch((error) => logger.error('[feedback-notifier] 扫描失败', error));
      }, scanIntervalMs);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      mailer.close?.();
    },
    notifySoon,
    drain,
  };
}
