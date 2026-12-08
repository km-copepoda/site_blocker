const BLOCKED_PATH = '/src/blocked.html';
const RESOURCE_TYPES = ['main_frame', 'sub_frame'];
const HOST_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// 解除期間以外は常にブロックする chrome:// のページ。
export const BLOCKED_CHROME_PAGES = ['settings', 'extensions', 'history'];
const BLOCKED_CHROME_PATTERN = new RegExp(`^chrome://(${BLOCKED_CHROME_PAGES.join('|')})([/?#]|$)`, 'i');

export function describeBlockedChromePages() {
  return BLOCKED_CHROME_PAGES.map((page) => `chrome://${page}`).join('、');
}

// 入力を "example.com" または "example.com/account" の形にそろえる。
export function normalizeEntry(input) {
  const raw = input.trim();
  if (!raw) throw new Error('サイトを入力してください。');
  if (isBlockedChromePage(raw)) {
    throw new Error(`${describeBlockedChromePages()} は登録しなくても自動でブロックされます。`);
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  let url;
  try {
    url = new URL(hasScheme ? raw : `https://${raw}`);
  } catch {
    throw new Error('サイトの形式が正しくありません。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('http または https のサイトを入力してください。');
  }

  const host = url.hostname.replace(/^www\./, '');
  if (!HOST_PATTERN.test(host)) {
    throw new Error('サイトの形式が正しくありません。');
  }
  return host + url.pathname.replace(/\/+$/, '');
}

function splitEntry(entry) {
  const slash = entry.indexOf('/');
  if (slash === -1) return { host: entry, path: '' };
  return { host: entry.slice(0, slash), path: entry.slice(slash) };
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function toDnrRule(entry, id) {
  const { host, path } = splitEntry(entry);
  const condition = path
    ? {
        regexFilter: `^https?://([^/?#]+\\.)?${escapeRegex(host)}(:[0-9]+)?${escapeRegex(path)}([/?#]|$)`,
        resourceTypes: RESOURCE_TYPES,
      }
    : { requestDomains: [host], resourceTypes: RESOURCE_TYPES };

  return {
    id,
    priority: 1,
    action: { type: 'redirect', redirect: { extensionPath: BLOCKED_PATH } },
    condition,
  };
}

export function toDnrRules(entries) {
  return entries.map((entry, index) => toDnrRule(entry, index + 1));
}

// SPAのページ移動はネットワーク要求を伴わないので、タブのURL変更でも同じ判定を行う。
export function isBlockedUrl(urlText, entries) {
  let url;
  try {
    url = new URL(urlText);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  const pathname = url.pathname.toLowerCase();
  return entries.some((entry) => {
    const { host, path } = splitEntry(entry);
    const hostMatches = url.hostname === host || url.hostname.endsWith(`.${host}`);
    if (!hostMatches) return false;
    if (!path) return true;
    const target = path.toLowerCase();
    return pathname === target || pathname === `${target}/` || pathname.startsWith(`${target}/`);
  });
}

export function isBlockedChromePage(urlText) {
  return BLOCKED_CHROME_PATTERN.test(urlText);
}
