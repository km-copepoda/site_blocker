import { findStartTimes } from './lib/activity-log.js';
import { createPasswordRecord, verifyPassword } from './lib/password.js';
import { describeBlockedChromePages, normalizeEntry } from './lib/rules.js';
import { DAY_LABELS, createWindow, describeWindow, systemTimeZone } from './lib/schedule.js';

const UNLOCK_MS = 10 * 60 * 1000;
const DEFAULT_DAYS = [1, 2, 3, 4, 5];

const element = (id) => document.getElementById(id);
const formatTime = (time) => new Date(time).toLocaleString('ja-JP');

function showView(id) {
  for (const view of ['setup-view', 'login-view', 'main-view']) {
    element(view).hidden = view !== id;
  }
}

async function renderBlocklist() {
  const { blocklist = [] } = await chrome.storage.local.get('blocklist');
  const items = blocklist.map((entry) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const remove = document.createElement('button');
    name.textContent = entry;
    remove.type = 'button';
    remove.textContent = '削除';
    remove.addEventListener('click', async () => {
      const { allowTimes = {} } = await chrome.storage.local.get('allowTimes');
      const { [entry]: _removed, ...rest } = allowTimes;
      await chrome.storage.local.set({
        blocklist: blocklist.filter((other) => other !== entry),
        allowTimes: rest,
      });
      await renderBlocklist();
    });
    item.append(name, remove);
    return item;
  });
  element('blocklist').replaceChildren(...items);
  await renderAllowTimes();
}

function renderDayOptions() {
  const labels = DAY_LABELS.map((label, day) => {
    const wrapper = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = String(day);
    checkbox.checked = DEFAULT_DAYS.includes(day);
    wrapper.append(checkbox, label);
    return wrapper;
  });
  element('allow-days').append(...labels);
}

async function renderAllowTimes() {
  const { blocklist = [], allowTimes = {}, timeZone } =
    await chrome.storage.local.get(['blocklist', 'allowTimes', 'timeZone']);

  const select = element('allow-entry');
  const selected = select.value;
  select.replaceChildren(
    ...blocklist.map((entry) => {
      const option = document.createElement('option');
      option.value = entry;
      option.textContent = entry;
      return option;
    }),
  );
  if (blocklist.includes(selected)) select.value = selected;
  element('allow-form').querySelector('button').disabled = blocklist.length === 0;

  const items = blocklist.flatMap((entry) =>
    (allowTimes[entry] ?? []).map((range, index) => {
      const item = document.createElement('li');
      const text = document.createElement('span');
      const remove = document.createElement('button');
      text.textContent = `${entry}　${describeWindow(range)}`;
      remove.type = 'button';
      remove.textContent = '削除';
      remove.addEventListener('click', async () => {
        const windows = allowTimes[entry].filter((_, other) => other !== index);
        const { [entry]: _removed, ...rest } = allowTimes;
        await chrome.storage.local.set({
          allowTimes: windows.length ? { ...rest, [entry]: windows } : rest,
        });
        await renderAllowTimes();
      });
      item.append(text, remove);
      return item;
    }),
  );
  if (items.length === 0) {
    const item = document.createElement('li');
    item.textContent = blocklist.length ? '登録はありません。常にブロックします。' : '先にブロックリストへサイトを追加してください。';
    items.push(item);
  }
  element('allow-list').replaceChildren(...items);
  element('time-zone-status').textContent =
    `時刻は ${timeZone ?? systemTimeZone()} の時間で判定します。切り替わりは最大1分遅れることがあります。`;
}

async function renderIncognitoStatus() {
  const allowed = await chrome.extension.isAllowedIncognitoAccess();
  element('incognito-status').textContent = allowed
    ? '許可されています。シークレットモードでも制限が効きます。'
    : '許可されていません。拡張の詳細画面で「シークレットモードでの実行を許可する」をオンにしてください。';
}

async function renderUnlockStatus() {
  const { settingsUnlockUntil = 0 } = await chrome.storage.local.get('settingsUnlockUntil');
  element('unlock-status').textContent =
    Date.now() < settingsUnlockUntil
      ? `${formatTime(settingsUnlockUntil)} までブロックを解除しています。`
      : `${describeBlockedChromePages()} をブロックしています。`;
}

async function renderStartTimes() {
  const { sessions = [] } = await chrome.storage.local.get('sessions');
  const items = findStartTimes(sessions).map((time) => {
    const item = document.createElement('li');
    item.textContent = formatTime(time);
    return item;
  });
  if (items.length === 0) {
    const item = document.createElement('li');
    item.textContent = '記録はありません。';
    items.push(item);
  }
  element('start-times').replaceChildren(...items);
}

async function openMainView() {
  showView('main-view');
  await Promise.all([renderBlocklist(), renderIncognitoStatus(), renderUnlockStatus(), renderStartTimes()]);
}

async function unlockSettings() {
  await chrome.storage.local.set({ settingsUnlockUntil: Date.now() + UNLOCK_MS });
  await renderUnlockStatus();
}

element('setup-view').addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = element('setup-password').value;
  if (password !== element('setup-confirm').value) {
    element('setup-error').textContent = 'パスワードが一致しません。';
    return;
  }
  await chrome.storage.local.set({
    passwordRecord: await createPasswordRecord(password),
    settingsUnlockUntil: Date.now() + UNLOCK_MS,
  });
  await openMainView();
});

element('login-view').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { passwordRecord } = await chrome.storage.local.get('passwordRecord');
  if (await verifyPassword(element('login-password').value, passwordRecord)) {
    await openMainView();
  } else {
    element('login-error').textContent = 'パスワードが違います。';
  }
});

element('add-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const entry = normalizeEntry(element('add-entry').value);
    const { blocklist = [] } = await chrome.storage.local.get('blocklist');
    if (!blocklist.includes(entry)) {
      await chrome.storage.local.set({ blocklist: [...blocklist, entry] });
    }
    element('add-entry').value = '';
    element('add-error').textContent = '';
    await renderBlocklist();
  } catch (error) {
    element('add-error').textContent = error.message;
  }
});

element('allow-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const entry = element('allow-entry').value;
    const days = [...element('allow-days').querySelectorAll('input:checked')].map((box) => Number(box.value));
    const range = createWindow(days, element('allow-start').value, element('allow-end').value);
    const { allowTimes = {}, timeZone } = await chrome.storage.local.get(['allowTimes', 'timeZone']);
    await chrome.storage.local.set({
      allowTimes: { ...allowTimes, [entry]: [...(allowTimes[entry] ?? []), range] },
      // 最初の登録時のタイムゾーンで固定し、端末の設定変更で時刻をずらせないようにする。
      timeZone: timeZone ?? systemTimeZone(),
    });
    element('allow-error').textContent = '';
    await renderAllowTimes();
  } catch (error) {
    element('allow-error').textContent = error.message;
  }
});

element('unlock-button').addEventListener('click', unlockSettings);
renderDayOptions();

const { passwordRecord } = await chrome.storage.local.get('passwordRecord');
showView(passwordRecord ? 'login-view' : 'setup-view');
