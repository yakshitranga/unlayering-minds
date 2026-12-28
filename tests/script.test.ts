import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  getRoot,
  resolvePageKey,
  wrapSlideIndex,
  isSafeRootRelativePath,
  isSafeInternalUrl,
  WHATSAPP_URL,
} = require('../js/script.js');

test('getRoot returns ./ at root and ../ inside top-level route folders', () => {
  assert.equal(getRoot('/'), './');
  assert.equal(getRoot('/index.html'), './');
  assert.equal(getRoot('/about/'), '../');
  assert.equal(getRoot('/about/index.html'), '../');
  assert.equal(getRoot('/services/'), '../');
  assert.equal(getRoot('/how-it-works/'), '../');
  assert.equal(getRoot('/contact/'), '../');
  assert.equal(getRoot('/book/'), '../');
  assert.equal(getRoot('/refund/'), '../');
  assert.equal(getRoot('/privacy/'), '../');
  assert.equal(getRoot('/terms/'), '../');
});

test('resolvePageKey matches every primary navigation page', () => {
  assert.equal(resolvePageKey('/'), 'home');
  assert.equal(resolvePageKey('/index.html'), 'home');
  assert.equal(resolvePageKey('/about/'), 'about');
  assert.equal(resolvePageKey('/about/index.html'), 'about');
  assert.equal(resolvePageKey('/services/'), 'services');
  assert.equal(resolvePageKey('/how-it-works/'), 'how-it-works');
  assert.equal(resolvePageKey('/contact/'), 'contact');
  assert.equal(resolvePageKey('/book/'), 'book');
  assert.equal(resolvePageKey('/privacy/'), '');
  assert.equal(resolvePageKey('/terms/'), '');
  assert.equal(resolvePageKey('/refund/'), '');
});

test('wrapSlideIndex wraps cleanly in both directions', () => {
  assert.equal(wrapSlideIndex(0, 5), 0);
  assert.equal(wrapSlideIndex(5, 5), 0);
  assert.equal(wrapSlideIndex(-1, 5), 4);
  assert.equal(wrapSlideIndex(3, 5), 3);
  assert.equal(wrapSlideIndex(2, 0), 0);
});

test('isSafeRootRelativePath rejects protocol-relative and backslash tricks', () => {
  assert.equal(isSafeRootRelativePath('/about/'), true);
  assert.equal(isSafeRootRelativePath('/images/logo.svg'), true);
  assert.equal(isSafeRootRelativePath('//evil.com'), false);
  assert.equal(isSafeRootRelativePath('/\\evil.com'), false);
  assert.equal(isSafeRootRelativePath('javascript:alert(1)'), false);
});

test('isSafeInternalUrl allows only same-origin http/https URLs', () => {
  const origin = 'https://unlayeringminds.com';
  assert.equal(isSafeInternalUrl('/services/', origin, origin)?.pathname, '/services/');
  assert.equal(isSafeInternalUrl('https://evil.com/phish', origin, origin), null);
  assert.equal(isSafeInternalUrl('javascript:alert(1)', origin, origin), null);
  assert.equal(isSafeInternalUrl('data:text/html,<script>', origin, origin), null);
});

test('WHATSAPP_URL includes pre-filled message parameter', () => {
  assert.ok(WHATSAPP_URL.startsWith('https://wa.me/919899681143?text='));
  assert.ok(decodeURIComponent(WHATSAPP_URL).includes('Unlayering Minds'));
});
