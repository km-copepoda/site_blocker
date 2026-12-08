import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeEntries,
  createWindow,
  describeWindow,
  minuteOfWeek,
  nextChangeTime,
  parseTime,
} from '../src/lib/schedule.js';

const TOKYO = 'Asia/Tokyo';
const WEEKDAY_SCHOOL = { 'youtube.com': [{ days: [1, 2, 3, 4, 5], start: 8 * 60, end: 15 * 60 }] };
// 2026-12-07 は月曜日。
const at = (text) => new Date(`${text}+09:00`);

test('時刻の入力を分に変え、不正な入力を拒否する', () => {
  assert.equal(parseTime('08:00'), 480);
  assert.equal(parseTime('24:00'), 1440);
  assert.throws(() => parseTime('8時'));
  assert.throws(() => parseTime('25:00'));
  assert.throws(() => createWindow([], '08:00', '15:00'), /曜日/);
  assert.throws(() => createWindow([1], '15:00', '08:00'), /終了時刻/);
});

test('時間帯を曜日順にそろえて表示する', () => {
  const range = createWindow([5, 1, 3, 1], '08:00', '15:00');
  assert.deepEqual(range, { days: [1, 3, 5], start: 480, end: 900 });
  assert.equal(describeWindow(range), '月・水・金 08:00〜15:00');
});

test('保存したタイムゾーンで曜日と時刻を求める', () => {
  assert.equal(minuteOfWeek(at('2026-12-07T08:30:00'), TOKYO), 1 * 1440 + 510);
  assert.equal(minuteOfWeek(at('2026-12-07T08:30:00'), 'UTC'), 0 * 1440 + 23 * 60 + 30);
});

test('許可時間帯の間だけブロックから外す', () => {
  const blocklist = ['youtube.com', 'game.test'];
  const check = (text) => activeEntries(blocklist, WEEKDAY_SCHOOL, at(text), TOKYO);
  assert.deepEqual(check('2026-12-07T07:59:00'), blocklist);
  assert.deepEqual(check('2026-12-07T08:00:00'), ['game.test']);
  assert.deepEqual(check('2026-12-07T14:59:00'), ['game.test']);
  assert.deepEqual(check('2026-12-07T15:00:00'), blocklist);
  assert.deepEqual(check('2026-12-12T10:00:00'), blocklist);
});

test('次に許可が切り替わる時刻を返す', () => {
  const next = (text) => nextChangeTime(WEEKDAY_SCHOOL, at(text), TOKYO);
  assert.equal(next('2026-12-07T07:00:30'), at('2026-12-07T08:00:00').getTime());
  assert.equal(next('2026-12-07T08:00:00'), at('2026-12-07T15:00:00').getTime());
  assert.equal(next('2026-12-11T16:00:00'), at('2026-12-14T08:00:00').getTime());
  assert.equal(nextChangeTime({}, at('2026-12-07T08:00:00'), TOKYO), null);
});
