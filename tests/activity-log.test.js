import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findStartTimes, recordHeartbeat } from '../src/lib/activity-log.js';

const MINUTE = 60 * 1000;

test('連続した稼働は1つの区間にまとめる', () => {
  let sessions = recordHeartbeat([], 0);
  sessions = recordHeartbeat(sessions, MINUTE);
  sessions = recordHeartbeat(sessions, 2 * MINUTE);
  assert.deepEqual(sessions, [{ start: 0, end: 2 * MINUTE }]);
  assert.deepEqual(findStartTimes(sessions), [0]);
});

test('間隔が空いた後の記録を開いた時刻として新しい順に返す', () => {
  let sessions = recordHeartbeat([], 0);
  sessions = recordHeartbeat(sessions, MINUTE);
  sessions = recordHeartbeat(sessions, 10 * MINUTE);
  sessions = recordHeartbeat(sessions, 11 * MINUTE);
  sessions = recordHeartbeat(sessions, 30 * MINUTE);
  assert.deepEqual(findStartTimes(sessions), [30 * MINUTE, 10 * MINUTE, 0]);
});

test('保存する区間は500件までにする', () => {
  let sessions = [];
  for (let i = 0; i < 510; i += 1) {
    sessions = recordHeartbeat(sessions, i * 10 * MINUTE);
  }
  assert.equal(sessions.length, 500);
  assert.equal(sessions[0].start, 10 * 10 * MINUTE);
});
