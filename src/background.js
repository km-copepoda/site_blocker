import { HEARTBEAT_MINUTES, recordHeartbeat } from './lib/activity-log.js';
import { isBlockedChromePage, isBlockedUrl, toDnrRules } from './lib/rules.js';
import { activeEntries, nextChangeTime, systemTimeZone } from './lib/schedule.js';

const ALARM_NAME = 'heartbeat';
const SCHEDULE_ALARM_NAME = 'schedule';
const SCHEDULE_KEYS = ['blocklist', 'allowTimes', 'timeZone'];
const ADMIN_PAGE = chrome.runtime.getURL('src/admin.html');
const BLOCKED_PAGE = chrome.runtime.getURL('src/blocked.html');

// 許可時間帯に入っているサイトを除いた、今ブロックすべき登録。
async function loadActiveEntries() {
  const { blocklist = [], allowTimes = {}, timeZone = systemTimeZone() } =
    await chrome.storage.local.get(SCHEDULE_KEYS);
  return activeEntries(blocklist, allowTimes, new Date(), timeZone);
}

async function scheduleNextChange() {
  const { allowTimes = {}, timeZone = systemTimeZone() } = await chrome.storage.local.get(SCHEDULE_KEYS);
  const when = nextChangeTime(allowTimes, new Date(), timeZone);
  if (when === null) {
    await chrome.alarms.clear(SCHEDULE_ALARM_NAME);
  } else {
    await chrome.alarms.create(SCHEDULE_ALARM_NAME, { when });
  }
}

let syncing = Promise.resolve();

// 複数のイベントから同時に呼ばれてもルールIDが衝突しないよう、順番に実行する。
function syncRules() {
  syncing = syncing.catch(() => {}).then(async () => {
    const rules = toDnrRules(await loadActiveEntries());
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const unchanged =
      JSON.stringify(existing.map(({ action, condition }) => ({ action, condition }))) ===
      JSON.stringify(rules.map(({ action, condition }) => ({ action, condition })));
    if (unchanged) return;
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map((rule) => rule.id),
      addRules: rules,
    });
  });
  return syncing;
}

async function loadBlockState() {
  const [{ passwordRecord, settingsUnlockUntil = 0 }, blocklist] = await Promise.all([
    chrome.storage.local.get(['passwordRecord', 'settingsUnlockUntil']),
    loadActiveEntries(),
  ]);
  return {
    blocklist,
    // 初期設定が終わるまでは、シークレットの許可のため chrome://extensions を開けるようにする。
    settingsBlocked: Boolean(passwordRecord) && Date.now() >= settingsUnlockUntil,
  };
}

function shouldBlock(url, state) {
  if (state.settingsBlocked && isBlockedChromePage(url)) return true;
  return isBlockedUrl(url, state.blocklist);
}

function redirectToBlockedPage(tabId) {
  return chrome.tabs.update(tabId, { url: BLOCKED_PAGE }).catch(() => {});
}

async function checkTab(tabId, url) {
  if (url && shouldBlock(url, await loadBlockState())) {
    await redirectToBlockedPage(tabId);
  }
}

async function checkAllTabs() {
  const [state, tabs] = await Promise.all([loadBlockState(), chrome.tabs.query({})]);
  await Promise.all(
    tabs
      .filter((tab) => shouldBlock(tab.pendingUrl || tab.url || '', state))
      .map((tab) => redirectToBlockedPage(tab.id)),
  );
}

async function heartbeat() {
  const { sessions = [] } = await chrome.storage.local.get('sessions');
  await chrome.storage.local.set({ sessions: recordHeartbeat(sessions, Date.now()) });
}

async function ensureAlarm() {
  const alarm = await chrome.alarms.get(ALARM_NAME);
  if (!alarm) {
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: HEARTBEAT_MINUTES });
  }
}

async function start() {
  await Promise.all([ensureAlarm(), syncRules(), scheduleNextChange(), heartbeat()]);
  await checkAllTabs();
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await start();
  if (reason === 'install') {
    await chrome.tabs.create({ url: ADMIN_PAGE });
  }
});

chrome.runtime.onStartup.addListener(start);

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name === ALARM_NAME) {
    // 時間帯の切り替えアラームが遅れても、1分以内には正しいルールに戻す。
    await Promise.all([heartbeat(), syncRules()]);
  } else if (name === SCHEDULE_ALARM_NAME) {
    await Promise.all([syncRules(), scheduleNextChange()]);
  } else {
    return;
  }
  await checkAllTabs();
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !SCHEDULE_KEYS.some((key) => changes[key])) return;
  await Promise.all([syncRules(), scheduleNextChange()]);
  await checkAllTabs();
});

chrome.tabs.onCreated.addListener((tab) => {
  checkTab(tab.id, tab.pendingUrl || tab.url);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  checkTab(tabId, changeInfo.url);
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: ADMIN_PAGE });
});
