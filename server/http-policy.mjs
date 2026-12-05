import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import path from 'node:path';

const LOCAL_PROXY_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function firstHeaderValue(value) {
  if (Array.isArray(value)) return value[0]?.trim() || '';
  return typeof value === 'string' ? value.split(',', 1)[0].trim() : '';
}

function tokensMatch(received, expected) {
  if (!received || !expected) return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

export function feedbackRemoteAddress(request, cdnTrustToken = process.env.CDN_TRUST_TOKEN || '') {
  const socketAddress = request.socket.remoteAddress || '';
  if (!LOCAL_PROXY_ADDRESSES.has(socketAddress)) return socketAddress;

  const cdnToken = firstHeaderValue(request.headers['x-oni-cdn-verify']);
  const cdnAddress = firstHeaderValue(request.headers['ali-cdn-real-ip']);
  if (tokensMatch(cdnToken, cdnTrustToken) && isIP(cdnAddress)) return cdnAddress;

  const forwardedAddress = firstHeaderValue(request.headers['x-forwarded-for']);
  return isIP(forwardedAddress) ? forwardedAddress : socketAddress;
}

export function cacheControlForStaticFile(filePath, distDir) {
  const relativePath = path.relative(distDir, filePath).split(path.sep).join('/');
  if (path.extname(relativePath).toLowerCase() === '.html') return 'no-cache';
  if (relativePath.startsWith('assets/')) return 'public, max-age=31536000, immutable';
  if (relativePath.startsWith('oni-icons/')) return 'public, max-age=2592000';
  if (relativePath === 'favicon.svg') return 'public, max-age=86400';
  return 'public, max-age=3600';
}

export function frameOptionsForStaticFile(filePath, distDir) {
  const relativePath = path.relative(distDir, filePath).split(path.sep).join('/');
  const isEmbeddedDocumentation = relativePath.startsWith('docs/static-ui/')
    && path.extname(relativePath).toLowerCase() === '.html';
  return isEmbeddedDocumentation ? 'SAMEORIGIN' : 'DENY';
}
