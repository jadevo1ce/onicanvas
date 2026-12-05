import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  cacheControlForStaticFile,
  feedbackRemoteAddress,
  frameOptionsForStaticFile,
} from './http-policy.mjs';

function request(remoteAddress, headers = {}) {
  return { socket: { remoteAddress }, headers };
}

test('feedbackRemoteAddress trusts the CDN real IP only with the shared token', () => {
  const headers = {
    'ali-cdn-real-ip': '203.0.113.8',
    'x-oni-cdn-verify': 'expected-token',
    'x-forwarded-for': '198.51.100.4',
  };
  assert.equal(feedbackRemoteAddress(request('127.0.0.1', headers), 'expected-token'), '203.0.113.8');
  assert.equal(feedbackRemoteAddress(request('127.0.0.1', headers), 'different-token'), '198.51.100.4');
});

test('feedbackRemoteAddress ignores proxy headers on a public socket', () => {
  assert.equal(feedbackRemoteAddress(request('198.51.100.9', {
    'ali-cdn-real-ip': '203.0.113.8',
    'x-oni-cdn-verify': 'expected-token',
  }), 'expected-token'), '198.51.100.9');
});

test('feedbackRemoteAddress rejects malformed forwarded addresses', () => {
  assert.equal(feedbackRemoteAddress(request('::1', {
    'x-forwarded-for': 'not-an-ip',
  })), '::1');
});

test('cacheControlForStaticFile separates hashed assets from mutable resources', () => {
  const distDir = path.resolve('/srv/oni-canvas/dist');
  assert.equal(cacheControlForStaticFile(path.join(distDir, 'index.html'), distDir), 'no-cache');
  assert.equal(cacheControlForStaticFile(path.join(distDir, 'docs/static-ui/categories/wide/zh-CN/light/index.html'), distDir), 'no-cache');
  assert.equal(cacheControlForStaticFile(path.join(distDir, 'assets/index-abc.js'), distDir), 'public, max-age=31536000, immutable');
  assert.equal(cacheControlForStaticFile(path.join(distDir, 'oni-icons/Oxygen.png'), distDir), 'public, max-age=2592000');
  assert.equal(cacheControlForStaticFile(path.join(distDir, 'favicon.svg'), distDir), 'public, max-age=86400');
  assert.equal(cacheControlForStaticFile(path.join(distDir, 'manifest.webmanifest'), distDir), 'public, max-age=3600');
});

test('frameOptionsForStaticFile permits only interactive documentation on the same origin', () => {
  const distDir = path.resolve('/srv/oni-canvas/dist');
  assert.equal(frameOptionsForStaticFile(path.join(distDir, 'index.html'), distDir), 'DENY');
  assert.equal(
    frameOptionsForStaticFile(path.join(distDir, 'docs/static-ui/categories/wide/zh-CN/light/index.html'), distDir),
    'SAMEORIGIN',
  );
  assert.equal(frameOptionsForStaticFile(path.join(distDir, 'docs/quick-start/place-desktop.png'), distDir), 'DENY');
  assert.equal(frameOptionsForStaticFile(path.resolve(distDir, '../outside.html'), distDir), 'DENY');
});
