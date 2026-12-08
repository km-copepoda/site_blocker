import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isBlockedChromePage,
  isBlockedUrl,
  normalizeEntry,
  toDnrRule,
} from '../src/lib/rules.js';

test('normalizeEntry はURLをドメインとパスにそろえる', () => {
  assert.equal(normalizeEntry(' Example.com '), 'example.com');
  assert.equal(normalizeEntry('https://www.example.com/'), 'example.com');
  assert.equal(normalizeEntry('https://www.youtube.com/account/?x=1'), 'youtube.com/account');
});

test('normalizeEntry は不正な入力を拒否する', () => {
  assert.throws(() => normalizeEntry(''));
  assert.throws(() => normalizeEntry('localhost'));
  assert.throws(() => normalizeEntry('ftp://example.com'));
  assert.throws(() => normalizeEntry('exa mple.com'));
});

test('normalizeEntry は自動ブロック対象の chrome:// ページにその旨を伝える', () => {
  assert.throws(() => normalizeEntry('chrome://settings'), /自動でブロック/);
  assert.throws(() => normalizeEntry('chrome://extensions/'), /自動でブロック/);
  assert.throws(() => normalizeEntry('chrome://history'), /自動でブロック/);
  assert.throws(() => normalizeEntry('chrome://downloads'), /http または https/);
});

test('ドメインはサブドメインを含めてブロックする', () => {
  const entries = ['example.com'];
  assert.equal(isBlockedUrl('https://example.com/', entries), true);
  assert.equal(isBlockedUrl('https://m.example.com/a', entries), true);
  assert.equal(isBlockedUrl('https://notexample.com/', entries), false);
  assert.equal(isBlockedUrl('https://example.com.evil.net/', entries), false);
});

test('パスは同じパス以下だけをブロックする', () => {
  const entries = ['youtube.com/account'];
  assert.equal(isBlockedUrl('https://www.youtube.com/account', entries), true);
  assert.equal(isBlockedUrl('https://www.youtube.com/account/privacy?a=1', entries), true);
  assert.equal(isBlockedUrl('https://www.youtube.com/accounting', entries), false);
  assert.equal(isBlockedUrl('https://www.youtube.com/watch', entries), false);
});

test('http と https 以外はブロックしない', () => {
  assert.equal(isBlockedUrl('chrome-extension://abc/example.com', ['example.com']), false);
  assert.equal(isBlockedUrl('not a url', ['example.com']), false);
});

test('ドメインのDNRルールは requestDomains を使う', () => {
  assert.deepEqual(toDnrRule('example.com', 1).condition.requestDomains, ['example.com']);
});

test('パスのDNRルールの正規表現は isBlockedUrl と同じ結果になる', () => {
  const entry = 'youtube.com/account';
  const regex = new RegExp(toDnrRule(entry, 1).condition.regexFilter, 'i');
  const urls = [
    'https://www.youtube.com/account',
    'https://youtube.com/account/privacy',
    'https://www.youtube.com/account?a=1',
    'https://www.youtube.com:443/account',
    'https://www.youtube.com/accounting',
    'https://www.youtube.com/watch',
    'https://youtube.com.evil.net/account',
    'https://notyoutube.com/account',
  ];
  for (const url of urls) {
    assert.equal(regex.test(url), isBlockedUrl(url, [entry]), url);
  }
});

test('自動ブロック対象の chrome:// ページだけを判定する', () => {
  assert.equal(isBlockedChromePage('chrome://settings'), true);
  assert.equal(isBlockedChromePage('chrome://settings/privacy'), true);
  assert.equal(isBlockedChromePage('chrome://extensions/?id=abc'), true);
  assert.equal(isBlockedChromePage('chrome://history'), true);
  assert.equal(isBlockedChromePage('chrome://history/?q=test'), true);
  assert.equal(isBlockedChromePage('chrome://downloads'), false);
  assert.equal(isBlockedChromePage('chrome://settingsfoo'), false);
});
