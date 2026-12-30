import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FEEDBACK_BODY_MAX_BYTES,
  FeedbackValidationError,
  storeFeedback,
} from './feedback-store.mjs';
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
import { createFeedbackNotifier, queueFeedbackNotification } from './feedback-notifier.mjs';
import {
  cacheControlForStaticFile,
  feedbackRemoteAddress,
  frameOptionsForStaticFile,
} from './http-policy.mjs';
import { readShowcase } from './showcase-store.mjs';
import {
  SHARE_BODY_MAX_BYTES,
  ShareStoreError,
  pruneExpiredShares,
  readShare,
  storeShare,
} from './share-store.mjs';

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(serverDir, '..');
const distDir = path.join(rootDir, 'dist');
const feedbackDir = path.resolve(process.env.FEEDBACK_DATA_DIR || path.join(rootDir, 'data', 'feedback'));
const shareDir = path.resolve(process.env.SHARE_DATA_DIR || path.join(feedbackDir, 'shares'));
const showcaseDir = path.resolve(process.env.SHOWCASE_DATA_DIR || path.join(feedbackDir, 'showcases'));
const port = Number.parseInt(process.env.PORT || '8787', 10);
const host = process.env.HOST || '0.0.0.0';
const apiOnly = process.env.API_ONLY === '1';
const adminUsername = process.env.FEEDBACK_ADMIN_USERNAME || '';
const adminPassword = process.env.FEEDBACK_ADMIN_PASSWORD || '';

let feedbackNotifier;
try {
  feedbackNotifier = createFeedbackNotifier({ rootDir: feedbackDir });
} catch (error) {
  console.error('[feedback-notifier] 配置无效，邮件通知已停用：', error instanceof Error ? error.message : error);
  feedbackNotifier = createFeedbackNotifier({ rootDir: feedbackDir, env: {} });
}

const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
]);

const rateBuckets = new Map();
const shareRateBuckets = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 10;
const adminAuthFailures = new Map();
const ADMIN_AUTH_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_AUTH_FAILURE_LIMIT = 20;

function securityHeaders(response, frameOptions = 'DENY') {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('X-Frame-Options', frameOptions);
}

function json(response, status, body) {
  securityHeaders(response);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

function adminSecurityHeaders(response) {
  securityHeaders(response);
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
}

function requireFeedbackAdmin(request, response) {
  if (!feedbackAdminConfigured(adminUsername, adminPassword)) {
    json(response, 404, { error: 'not_found' });
    return false;
  }
  const remoteAddress = feedbackRemoteAddress(request);
  const now = Date.now();
  const recentFailures = (adminAuthFailures.get(remoteAddress) || [])
    .filter((time) => now - time < ADMIN_AUTH_WINDOW_MS);
  if (recentFailures.length >= ADMIN_AUTH_FAILURE_LIMIT) {
    adminSecurityHeaders(response);
    response.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '900' });
    response.end('登录尝试过于频繁，请稍后再试');
    return false;
  }
  if (feedbackAdminAuthorized(request, adminUsername, adminPassword)) {
    adminAuthFailures.delete(remoteAddress);
    return true;
  }
  recentFailures.push(now);
  adminAuthFailures.set(remoteAddress, recentFailures);
  adminSecurityHeaders(response);
  response.writeHead(401, {
    'Content-Type': 'text/plain; charset=utf-8',
    'WWW-Authenticate': 'Basic realm="ONI Canvas Feedback", charset="UTF-8"',
  });
  response.end('需要登录反馈后台');
  return false;
}

function decodeAdminPathComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new FeedbackAdminNotFoundError();
  }
}

function html(response, status, body) {
  adminSecurityHeaders(response);
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(body);
}

async function serveFeedbackAdmin(request, response, pathname) {
  if (!requireFeedbackAdmin(request, response)) return;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    json(response, 405, { error: 'method_not_allowed' });
    return;
  }

  if (pathname === '/feedback-admin' || pathname === '/feedback-admin/') {
    const entries = await listFeedbackEntries(feedbackDir);
    if (request.method === 'HEAD') {
      adminSecurityHeaders(response);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end();
      return;
    }
    html(response, 200, renderFeedbackList(entries));
    return;
  }

  const detailMatch = /^\/feedback-admin\/([^/]+)$/.exec(pathname);
  if (detailMatch) {
    const entry = await readFeedbackEntry(feedbackDir, decodeAdminPathComponent(detailMatch[1]));
    if (request.method === 'HEAD') {
      adminSecurityHeaders(response);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end();
      return;
    }
    html(response, 200, renderFeedbackDetail(entry));
    return;
  }

  const fileMatch = /^\/api\/admin\/feedback\/([^/]+)\/files\/([^/]+)$/.exec(pathname);
  if (fileMatch) {
    const file = await resolveFeedbackFile(
      feedbackDir,
      decodeAdminPathComponent(fileMatch[1]),
      decodeAdminPathComponent(fileMatch[2]),
    );
    adminSecurityHeaders(response);
    const headers = { 'Content-Type': file.mimeType };
    if (file.downloadName) headers['Content-Disposition'] = `attachment; filename="${file.downloadName}"`;
    response.writeHead(200, headers);
    if (request.method === 'HEAD') response.end();
    else createReadStream(file.filePath).pipe(response);
    return;
  }

  json(response, 404, { error: 'not_found' });
}

function allowFeedback(remoteAddress) {
  const key = remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (rateBuckets.get(key) || []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now);
  rateBuckets.set(key, recent);
  return true;
}

function allowShare(remoteAddress) {
  const key = remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (shareRateBuckets.get(key) || []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now);
  shareRateBuckets.set(key, recent);
  return true;
}

function readJsonBody(request, {
  maxBytes = FEEDBACK_BODY_MAX_BYTES,
  makeError = (message, status) => new FeedbackValidationError(message, status),
  tooLargeMessage = '反馈内容过大',
  invalidMessage = '请求不是有效的 JSON',
} = {}) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let tooLarge = false;
    const chunks = [];
    request.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    request.on('end', () => {
      if (tooLarge) {
        reject(makeError(tooLargeMessage, 413));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(makeError(invalidMessage, 400));
      }
    });
    request.on('error', reject);
  });
}

async function serveStatic(request, response, pathname) {
  if (apiOnly) {
    json(response, 404, { error: 'not_found' });
    return;
  }
  const requested = pathname === '/' ? '/index.html' : pathname;
  const decoded = decodeURIComponent(requested);
  const candidate = path.resolve(distDir, `.${decoded}`);
  const insideDist = candidate === distDir || candidate.startsWith(`${distDir}${path.sep}`);
  if (!insideDist) {
    json(response, 404, { error: 'not_found' });
    return;
  }

  let filePath = candidate;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not a file');
  } catch {
    filePath = path.join(distDir, 'index.html');
    try {
      await access(filePath);
    } catch {
      json(response, 503, { error: 'frontend_not_built', message: '请先运行 pnpm build' });
      return;
    }
  }

  const frameOptions = frameOptionsForStaticFile(filePath, distDir);
  securityHeaders(response, frameOptions);
  if (frameOptions === 'SAMEORIGIN') {
    response.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  }
  response.writeHead(200, {
    'Content-Type': CONTENT_TYPES.get(path.extname(filePath).toLowerCase()) || 'application/octet-stream',
    'Cache-Control': cacheControlForStaticFile(filePath, distDir),
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/feedback-admin'
      || url.pathname.startsWith('/feedback-admin/')
      || url.pathname.startsWith('/api/admin/feedback/')) {
      await serveFeedbackAdmin(request, response, url.pathname);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/health') {
      json(response, 200, { ok: true });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/feedback') {
      if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
        json(response, 415, { error: 'unsupported_media_type', message: '仅支持 JSON 请求' });
        return;
      }
      if (!allowFeedback(feedbackRemoteAddress(request))) {
        json(response, 429, { error: 'rate_limited', message: '提交太频繁，请稍后再试' });
        return;
      }
      const payload = await readJsonBody(request);
      const stored = await storeFeedback(feedbackDir, payload);
      if (feedbackNotifier.enabled) {
        await queueFeedbackNotification(feedbackDir, stored).catch((error) => {
          console.error(`[feedback-notifier] 无法创建通知任务：${stored.id}`, error);
        });
      }
      json(response, 201, { ok: true, id: stored.id });
      feedbackNotifier.notifySoon();
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/shares') {
      if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
        json(response, 415, { error: 'unsupported_media_type', message: '仅支持 JSON 请求' });
        return;
      }
      if (!allowShare(feedbackRemoteAddress(request))) {
        json(response, 429, { error: 'rate_limited', message: '生成分享链接过于频繁，请稍后再试' });
        return;
      }
      const payload = await readJsonBody(request, {
        maxBytes: SHARE_BODY_MAX_BYTES,
        makeError: (message, status) => new ShareStoreError('invalid_request', message, status),
        tooLargeMessage: '分享画布过大，请改用 JSON 文件分享',
      });
      const stored = await storeShare(shareDir, payload);
      json(response, 201, { ok: true, ...stored });
      return;
    }
    const showcaseMatch = /^\/api\/showcases\/([^/]+)$/.exec(url.pathname);
    if (showcaseMatch) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('Allow', 'GET, HEAD');
        json(response, 405, { error: 'method_not_allowed' });
        return;
      }
      const shared = await readShowcase(showcaseDir, showcaseMatch[1]);
      securityHeaders(response);
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(shared.archive, 'utf8')),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'X-Share-Kind': 'showcase',
        'X-Share-Title': encodeURIComponent(shared.metadata.title),
        'X-Share-Created-At': shared.metadata.createdAt,
        'X-Share-Updated-At': shared.metadata.updatedAt,
        'X-Share-Revision': shared.metadata.revision,
      });
      if (request.method === 'HEAD') response.end();
      else response.end(shared.archive);
      return;
    }
    const shareMatch = /^\/api\/shares\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (shareMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      const shared = await readShare(shareDir, shareMatch[1]);
      securityHeaders(response);
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(shared.archive, 'utf8')),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'X-Share-Id': shared.metadata.id,
        'X-Share-Created-At': shared.metadata.createdAt,
        'X-Share-Expires-At': shared.metadata.expiresAt,
      });
      if (request.method === 'HEAD') response.end();
      else response.end(shared.archive);
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      json(response, 404, { error: 'not_found' });
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      json(response, 405, { error: 'method_not_allowed' });
      return;
    }
    await serveStatic(request, response, url.pathname);
  } catch (error) {
    if (error instanceof FeedbackAdminNotFoundError) {
      json(response, 404, { error: 'not_found' });
      return;
    }
    if (error instanceof FeedbackValidationError) {
      json(response, error.status || 400, { error: 'invalid_feedback', message: error.message });
      return;
    }
    if (error instanceof ShareStoreError) {
      json(response, error.status || 400, { error: error.code, message: error.message });
      return;
    }
    console.error('[feedback-server] 请求处理失败:', error);
    json(response, 500, { error: 'internal_error', message: '服务器暂时无法保存反馈' });
  }
});

server.listen(port, host, () => {
  console.log(`[feedback-server] ${apiOnly ? 'API' : '应用'}已启动：http://${host}:${port}`);
  console.log(`[feedback-server] 反馈目录：${feedbackDir}`);
  console.log(`[feedback-server] 分享目录：${shareDir}`);
  console.log(`[feedback-server] 反馈后台：${feedbackAdminConfigured(adminUsername, adminPassword) ? '已启用' : '未配置'}`);
  console.log(`[feedback-server] 邮件通知：${feedbackNotifier.enabled ? '已启用' : '未配置'}`);
  feedbackNotifier.start();
});

const sharePruneTimer = setInterval(() => {
  pruneExpiredShares(shareDir)
    .then((removed) => { if (removed > 0) console.log(`[share-store] 已清理 ${removed} 个过期分享`); })
    .catch((error) => console.error('[share-store] 清理过期分享失败:', error));
}, 24 * 60 * 60 * 1000);
sharePruneTimer.unref();
pruneExpiredShares(shareDir)
  .then((removed) => { if (removed > 0) console.log(`[share-store] 启动时清理 ${removed} 个过期分享`); })
  .catch((error) => console.error('[share-store] 启动清理失败:', error));

function shutdown(signal) {
  console.log(`[feedback-server] 收到 ${signal}，正在关闭`);
  clearInterval(sharePruneTimer);
  feedbackNotifier.stop();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
