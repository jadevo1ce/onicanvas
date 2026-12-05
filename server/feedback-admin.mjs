import { timingSafeEqual } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const FEEDBACK_ID_PATTERN = /^\d{14}-[0-9a-f]{8}$/;
const FEEDBACK_MONTH_PATTERN = /^\d{4}-\d{2}$/;
const MAX_LIST_ENTRIES = 500;

export class FeedbackAdminNotFoundError extends Error {
  constructor(message = '反馈不存在') {
    super(message);
    this.name = 'FeedbackAdminNotFoundError';
  }
}

function constantTimeMatch(received, expected) {
  if (!received || !expected) return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

export function feedbackAdminConfigured(username, password) {
  return Boolean(username && password);
}

export function feedbackAdminAuthorized(request, username, password) {
  if (!feedbackAdminConfigured(username, password)) return false;
  const authorization = String(request.headers.authorization || '');
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})$/i.exec(authorization);
  if (!match) return false;

  let decoded;
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8');
  } catch {
    return false;
  }
  const separator = decoded.indexOf(':');
  if (separator < 0) return false;
  return constantTimeMatch(decoded.slice(0, separator), username)
    && constantTimeMatch(decoded.slice(separator + 1), password);
}

function feedbackEntryDir(rootDir, id) {
  if (!FEEDBACK_ID_PATTERN.test(id)) throw new FeedbackAdminNotFoundError();
  const root = path.resolve(rootDir);
  const month = `${id.slice(0, 4)}-${id.slice(4, 6)}`;
  const entryDir = path.resolve(root, month, id);
  if (!entryDir.startsWith(`${root}${path.sep}`)) throw new FeedbackAdminNotFoundError();
  return entryDir;
}

function normalizeMetadata(value, id) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new FeedbackAdminNotFoundError();
  const images = Array.isArray(value.images)
    ? value.images.filter((image) => image && typeof image === 'object' && typeof image.filename === 'string')
    : [];
  return {
    id,
    submittedAt: typeof value.submittedAt === 'string' ? value.submittedAt : '',
    message: typeof value.message === 'string' ? value.message : '',
    images: images.map((image) => ({
      filename: image.filename,
      originalName: typeof image.originalName === 'string' ? image.originalName : image.filename,
      mimeType: typeof image.mimeType === 'string' ? image.mimeType : 'application/octet-stream',
      bytes: Number.isFinite(image.bytes) ? image.bytes : 0,
    })),
    canvasStored: value.canvasStored === true,
    context: value.context && typeof value.context === 'object' && !Array.isArray(value.context) ? value.context : {},
  };
}

export async function readFeedbackEntry(rootDir, id) {
  const entryDir = feedbackEntryDir(rootDir, id);
  try {
    const raw = await readFile(path.join(entryDir, 'feedback.json'), 'utf8');
    return normalizeMetadata(JSON.parse(raw), id);
  } catch (error) {
    if (error instanceof FeedbackAdminNotFoundError) throw error;
    throw new FeedbackAdminNotFoundError();
  }
}

export async function listFeedbackEntries(rootDir, limit = MAX_LIST_ENTRIES) {
  const boundedLimit = Math.max(1, Math.min(MAX_LIST_ENTRIES, Number(limit) || MAX_LIST_ENTRIES));
  let months;
  try {
    months = await readdir(path.resolve(rootDir), { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }

  const entries = [];
  const monthNames = months
    .filter((entry) => entry.isDirectory() && FEEDBACK_MONTH_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();

  for (const month of monthNames) {
    const monthDir = path.join(path.resolve(rootDir), month);
    const children = await readdir(monthDir, { withFileTypes: true });
    const ids = children
      .filter((entry) => entry.isDirectory() && FEEDBACK_ID_PATTERN.test(entry.name))
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const id of ids) {
      try {
        entries.push(await readFeedbackEntry(rootDir, id));
      } catch (error) {
        if (!(error instanceof FeedbackAdminNotFoundError)) throw error;
      }
      if (entries.length >= boundedLimit) return entries;
    }
  }
  return entries;
}

export async function resolveFeedbackFile(rootDir, id, filename) {
  const metadata = await readFeedbackEntry(rootDir, id);
  const image = metadata.images.find((candidate) => candidate.filename === filename);
  const isCanvas = filename === 'canvas.json' && metadata.canvasStored;
  if (!image && !isCanvas) throw new FeedbackAdminNotFoundError('附件不存在');

  const entryDir = feedbackEntryDir(rootDir, id);
  const filePath = path.resolve(entryDir, filename);
  if (!filePath.startsWith(`${entryDir}${path.sep}`)) throw new FeedbackAdminNotFoundError('附件不存在');
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new FeedbackAdminNotFoundError('附件不存在');
  } catch (error) {
    if (error instanceof FeedbackAdminNotFoundError) throw error;
    throw new FeedbackAdminNotFoundError('附件不存在');
  }
  return {
    filePath,
    mimeType: image?.mimeType || 'application/json; charset=utf-8',
    downloadName: isCanvas ? `oni-canvas-feedback-${id}.json` : null,
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '未知时间';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    dateStyle: 'medium',
    timeStyle: 'medium',
    hour12: false,
  }).format(date);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function pageShell(title, content) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · 缺氧计算画布</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#f7f5f2; color:#292623; }
    * { box-sizing:border-box; }
    body { margin:0; }
    a { color:#8e3e63; text-decoration:none; }
    a:hover { text-decoration:underline; }
    header { position:sticky; top:0; z-index:2; display:flex; align-items:center; justify-content:space-between; padding:16px 24px; border-bottom:1px solid #ded8d1; background:rgba(255,255,255,.94); backdrop-filter:blur(10px); }
    header strong { color:#8e3e63; }
    main { width:min(1040px, calc(100% - 32px)); margin:28px auto 64px; }
    .summary { margin:0 0 18px; color:#716a63; font-size:14px; }
    .card { display:block; margin:0 0 12px; padding:18px 20px; border:1px solid #ded8d1; border-radius:14px; background:#fff; box-shadow:0 5px 20px rgba(65,51,42,.05); color:inherit; }
    .card:hover { border-color:#b9829a; text-decoration:none; }
    .meta { display:flex; flex-wrap:wrap; gap:8px 14px; margin-bottom:9px; color:#716a63; font-size:12px; }
    .message { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.7; }
    .badges { display:flex; flex-wrap:wrap; gap:7px; margin-top:12px; }
    .badge { padding:3px 8px; border-radius:999px; background:#f2e8ed; color:#85405f; font-size:12px; }
    .detail { padding:24px; border:1px solid #ded8d1; border-radius:16px; background:#fff; }
    .detail h1 { margin:0 0 8px; font-size:22px; }
    .detail h2 { margin:28px 0 12px; font-size:16px; }
    .detail pre { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; font:inherit; line-height:1.8; }
    .context { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:8px 16px; font-size:13px; }
    .context dt { color:#716a63; }
    .context dd { margin:0; overflow-wrap:anywhere; }
    .images { display:grid; gap:14px; grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr)); }
    figure { margin:0; padding:10px; border:1px solid #e7e1dc; border-radius:12px; background:#fbfaf8; }
    figure img { display:block; width:100%; max-height:620px; object-fit:contain; border-radius:8px; background:#fff; }
    figcaption { margin-top:8px; color:#716a63; font-size:12px; overflow-wrap:anywhere; }
    .empty { padding:52px 20px; text-align:center; border:1px dashed #cfc6be; border-radius:14px; color:#716a63; background:#fff; }
    .button { display:inline-flex; align-items:center; min-height:38px; padding:0 14px; border-radius:9px; background:#8e3e63; color:#fff; font-size:13px; font-weight:700; }
    .button:hover { background:#74324f; text-decoration:none; }
    @media (max-width:600px) { header { padding:13px 16px; } main { margin-top:18px; } .card,.detail { padding:16px; } }
  </style>
</head>
<body>
  <header><strong>缺氧计算画布 · 反馈后台</strong><a href="/feedback-admin/">全部反馈</a></header>
  <main>${content}</main>
</body>
</html>`;
}

export function renderFeedbackList(entries) {
  const cards = entries.map((entry) => {
    const badges = [
      entry.images.length ? `${entry.images.length} 张图片` : '',
      entry.canvasStored ? '包含画布存档' : '',
    ].filter(Boolean).map((label) => `<span class="badge">${escapeHtml(label)}</span>`).join('');
    return `<a class="card" href="/feedback-admin/${encodeURIComponent(entry.id)}">
      <div class="meta"><span>${escapeHtml(formatTime(entry.submittedAt))}</span><span>${escapeHtml(entry.id)}</span></div>
      <p class="message">${escapeHtml(entry.message)}</p>
      ${badges ? `<div class="badges">${badges}</div>` : ''}
    </a>`;
  }).join('');
  return pageShell('反馈列表', `<p class="summary">共显示 ${entries.length} 条最近反馈</p>${cards || '<div class="empty">还没有收到反馈</div>'}`);
}

export function renderFeedbackDetail(entry) {
  const contextRows = Object.entries(entry.context)
    .filter(([, value]) => typeof value === 'string' && value)
    .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join('');
  const images = entry.images.map((image) => {
    const url = `/api/admin/feedback/${encodeURIComponent(entry.id)}/files/${encodeURIComponent(image.filename)}`;
    return `<figure><a href="${url}" target="_blank" rel="noreferrer"><img src="${url}" alt="${escapeHtml(image.originalName)}" loading="lazy"></a><figcaption>${escapeHtml(image.originalName)} · ${escapeHtml(formatBytes(image.bytes))}</figcaption></figure>`;
  }).join('');
  return pageShell(`反馈 ${entry.id}`, `<article class="detail">
    <h1>反馈详情</h1>
    <div class="meta"><span>${escapeHtml(formatTime(entry.submittedAt))}</span><span>${escapeHtml(entry.id)}</span></div>
    <h2>问题描述</h2>
    <pre>${escapeHtml(entry.message)}</pre>
    ${contextRows ? `<h2>提交环境</h2><dl class="context">${contextRows}</dl>` : ''}
    ${images ? `<h2>图片</h2><div class="images">${images}</div>` : ''}
    ${entry.canvasStored ? `<h2>画布存档</h2><a class="button" href="/api/admin/feedback/${encodeURIComponent(entry.id)}/files/canvas.json">下载 JSON 存档</a>` : ''}
  </article>`);
}
