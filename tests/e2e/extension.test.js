import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const EXTENSION_PATH = fileURLToPath(new URL('../../', import.meta.url));
const PASSWORD = 'parent-password';
const POLL_MS = 100;
const SETTLE_MS = 1000;

let browser;
let server;
let port;
let extensionOrigin;

// どのホスト名で来ても、パスをタイトルにしたページを返す。
function startServer() {
  return new Promise((resolve) => {
    const instance = createServer((request, response) => {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(`<!DOCTYPE html><title>${request.headers.host}${request.url}</title><p>ok</p>`);
    });
    instance.listen(0, '127.0.0.1', () => resolve(instance));
  });
}

const siteUrl = (host, path = '/') => `http://${host}:${port}${path}`;
const blockedPageUrl = () => `${extensionOrigin}/src/blocked.html`;

async function worker() {
  const target = await browser.waitForTarget(
    (candidate) => candidate.type() === 'service_worker' && candidate.url().startsWith(extensionOrigin),
  );
  return target.worker();
}

async function storage() {
  return (await worker()).evaluate(() => chrome.storage.local.get(null));
}

async function setStorage(values) {
  await (await worker()).evaluate((items) => chrome.storage.local.set(items), values);
}

async function waitFor(check, message, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  assert.fail(message);
}

async function visit(url) {
  const page = await browser.newPage();
  // リダイレクト先が拡張のページだと、goto が中断扱いで失敗することがある。
  await page.goto(url).catch(() => {});
  return page;
}

async function assertBlocked(url) {
  const page = await visit(url);
  await waitFor(() => page.url() === blockedPageUrl(), `${url} がブロックされなかった。現在のURL: ${page.url()}`);
  await page.close();
}

async function assertAllowed(url) {
  const page = await visit(url);
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  assert.equal(page.url(), url, `${url} がブロックされた`);
  await page.close();
}

async function openAdmin() {
  const page = await browser.newPage();
  await page.goto(`${extensionOrigin}/src/admin.html`);
  return page;
}

async function addEntry(page, entry) {
  await page.$eval('#add-entry', (input) => { input.value = ''; });
  await page.type('#add-entry', entry);
  await page.click('#add-form button');
}

async function waitForRules(count) {
  await waitFor(
    async () => (await worker()).evaluate(
      async (expected) => (await chrome.declarativeNetRequest.getDynamicRules()).length === expected,
      count,
    ),
    `ブロックルールが ${count} 件にならなかった`,
  );
}

describe('Site Blocker', { timeout: 120000 }, () => {
  before(async () => {
    server = await startServer();
    port = server.address().port;
    browser = await puppeteer.launch({
      headless: true,
      pipe: true,
      enableExtensions: [EXTENSION_PATH],
      args: ['--host-resolver-rules=MAP *.test 127.0.0.1'],
    });
    const target = await browser.waitForTarget((candidate) => candidate.type() === 'service_worker');
    // Node の URL は chrome-extension: の origin を "null" にするため、文字列から取り出す。
    extensionOrigin = target.url().split('/').slice(0, 3).join('/');
  });

  after(async () => {
    await browser?.close();
    server?.close();
  });

  it('インストール時に管理画面が開き、パスワードを設定できる', async () => {
    const target = await browser.waitForTarget((candidate) => candidate.url().endsWith('/src/admin.html'));
    const page = await target.page();
    await page.waitForSelector('#setup-view:not([hidden])');
    await page.type('#setup-password', PASSWORD);
    await page.type('#setup-confirm', PASSWORD);
    await page.click('#setup-view button');
    await page.waitForSelector('#main-view:not([hidden])');

    const { passwordRecord } = await storage();
    assert.ok(passwordRecord.hash);
    assert.equal(JSON.stringify(passwordRecord).includes(PASSWORD), false);
    await page.close();
  });

  it('稼働ログが記録されている', async () => {
    const { sessions = [] } = await storage();
    assert.ok(sessions.length >= 1);
  });

  it('間違ったパスワードでは管理画面に入れない', async () => {
    const page = await openAdmin();
    await page.waitForSelector('#login-view:not([hidden])');
    await page.type('#login-password', 'wrong-password');
    await page.click('#login-view button');
    await page.waitForFunction(() => document.querySelector('#login-error').textContent !== '');
    assert.equal(await page.$eval('#main-view', (element) => element.hidden), true);
    await page.close();
  });

  it('正しいパスワードで入り、ブロックリストに登録できる', async () => {
    const page = await openAdmin();
    await page.waitForSelector('#login-view:not([hidden])');
    await page.type('#login-password', PASSWORD);
    await page.click('#login-view button');
    await page.waitForSelector('#main-view:not([hidden])');

    await addEntry(page, 'https://www.blocked.test/');
    await addEntry(page, 'pathsite.test/account');
    await addEntry(page, 'not a site');
    await page.waitForFunction(() => document.querySelector('#add-error').textContent !== '');

    await waitForRules(2);
    const { blocklist } = await storage();
    assert.deepEqual(blocklist, ['blocked.test', 'pathsite.test/account']);
    await page.close();
  });

  it('登録したドメインとサブドメインが開けない', async () => {
    await assertBlocked(siteUrl('blocked.test'));
    await assertBlocked(siteUrl('www.blocked.test', '/page'));
    await assertBlocked(siteUrl('sub.blocked.test'));
  });

  it('登録していないサイトは開ける', async () => {
    await assertAllowed(siteUrl('other.test', '/'));
  });

  it('登録したパスだけが開けない', async () => {
    await assertBlocked(siteUrl('pathsite.test', '/account'));
    await assertBlocked(siteUrl('pathsite.test', '/account/privacy'));
    await assertAllowed(siteUrl('pathsite.test', '/accounting'));
    await assertAllowed(siteUrl('pathsite.test', '/home'));
  });

  it('ページを再読み込みしないサイト内移動でも開けない', async () => {
    const page = await visit(siteUrl('pathsite.test', '/home'));
    await page.evaluate(() => history.pushState({}, '', '/account'));
    await waitFor(() => page.url() === blockedPageUrl(), 'pushState での移動がブロックされなかった');
    await page.close();
  });

  it('ブロック画面に拡張名が出ない', async () => {
    const page = await visit(siteUrl('blocked.test'));
    await waitFor(() => page.url() === blockedPageUrl(), 'ブロック画面が開かなかった');
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    assert.match(text, /このサイトにアクセスできません/);
    assert.doesNotMatch(text, /Site Blocker|拡張/);
    await page.close();
  });

  it('解除中はChromeの設定画面を開ける', async () => {
    await assertAllowed('chrome://settings/');
  });

  it('解除期間が終わるとChromeの設定画面が開けない', async () => {
    await setStorage({ settingsUnlockUntil: 0 });
    await assertBlocked('chrome://settings/');
    await assertBlocked('chrome://settings/privacy');
    await assertBlocked('chrome://settings/clearBrowserData');
    await assertBlocked('chrome://extensions/');
    await assertBlocked('chrome://history/');
  });

  it('許可時間帯の間だけ開ける', async () => {
    const allDay = { days: [0, 1, 2, 3, 4, 5, 6], start: 0, end: 1440 };
    await setStorage({ allowTimes: { 'blocked.test': [allDay] } });
    await waitForRules(1);
    await assertAllowed(siteUrl('blocked.test', '/'));
    await assertBlocked(siteUrl('pathsite.test', '/account'));

    await setStorage({ allowTimes: {} });
    await waitForRules(2);
    await assertBlocked(siteUrl('blocked.test', '/'));
  });

  it('管理画面から許可時間帯を登録できる', async () => {
    const page = await openAdmin();
    await page.type('#login-password', PASSWORD);
    await page.click('#login-view button');
    await page.waitForSelector('#main-view:not([hidden])');
    await page.select('#allow-entry', 'blocked.test');
    await page.click('#allow-form button');
    await page.waitForFunction(() => document.querySelector('#allow-list').textContent.includes('08:00〜15:00'));
    const { allowTimes, timeZone } = await storage();
    assert.deepEqual(allowTimes, { 'blocked.test': [{ days: [1, 2, 3, 4, 5], start: 480, end: 900 }] });
    assert.ok(timeZone);
    await setStorage({ allowTimes: {} });
    await page.close();
  });

  it('ブロックリストから削除すると開けるようになる', async () => {
    const page = await openAdmin();
    await page.type('#login-password', PASSWORD);
    await page.click('#login-view button');
    await page.waitForSelector('#blocklist li');
    await page.click('#blocklist li button');
    await waitForRules(1);
    await page.close();

    await assertAllowed(siteUrl('blocked.test', '/'));
  });
});
