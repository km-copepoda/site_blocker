export const HEARTBEAT_MINUTES = 1;

const GAP_THRESHOLD_MS = 3 * HEARTBEAT_MINUTES * 60 * 1000;
const MAX_SESSIONS = 500;

// 連続した稼働は1件の区間にまとめ、保存量を抑える。
export function recordHeartbeat(sessions, now) {
  const last = sessions.at(-1);
  if (last && now - last.end <= GAP_THRESHOLD_MS) {
    return [...sessions.slice(0, -1), { start: last.start, end: now }];
  }
  return [...sessions, { start: now, end: now }].slice(-MAX_SESSIONS);
}

// 各区間の開始が、起動またはスリープからの復帰で拡張が動き始めた時刻になる。
export function findStartTimes(sessions) {
  return sessions.map((session) => session.start).reverse();
}
