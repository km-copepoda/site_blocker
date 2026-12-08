const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export const DAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

export function systemTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// "08:30" を 0時からの分に変える。
export function parseTime(text) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) throw new Error('時刻は 08:00 の形で入力してください。');
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) {
    throw new Error('時刻は 00:00 から 24:00 の間で入力してください。');
  }
  return hours * 60 + minutes;
}

export function formatMinutes(total) {
  const hours = String(Math.floor(total / 60)).padStart(2, '0');
  const minutes = String(total % 60).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function createWindow(days, startText, endText) {
  const sortedDays = [...new Set(days)].sort((a, b) => a - b);
  if (sortedDays.length === 0) throw new Error('曜日を1つ以上選んでください。');
  const start = parseTime(startText);
  const end = parseTime(endText);
  if (end <= start) throw new Error('終了時刻は開始時刻より後にしてください。日をまたぐ場合は2つに分けて登録します。');
  return { days: sortedDays, start, end };
}

export function describeWindow({ days, start, end }) {
  const dayText = days.map((day) => DAY_LABELS[day]).join('・');
  return `${dayText} ${formatMinutes(start)}〜${formatMinutes(end)}`;
}

// 端末のタイムゾーン設定を変えられても時刻がずれないよう、保存したタイムゾーンで曜日と時刻を求める。
export function minuteOfWeek(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return WEEKDAY_INDEX[parts.weekday] * MINUTES_PER_DAY + Number(parts.hour) * 60 + Number(parts.minute);
}

function windowContains({ days, start, end }, minute) {
  const day = Math.floor(minute / MINUTES_PER_DAY);
  const time = minute % MINUTES_PER_DAY;
  return days.includes(day) && time >= start && time < end;
}

// 許可時間帯に入っていない登録だけを返す。
export function activeEntries(blocklist, allowTimes, date, timeZone) {
  const minute = minuteOfWeek(date, timeZone);
  return blocklist.filter(
    (entry) => !(allowTimes[entry] ?? []).some((window) => windowContains(window, minute)),
  );
}

// 次にどれかの許可時間帯が始まるか終わる時刻。許可時間帯がなければ null。
export function nextChangeTime(allowTimes, date, timeZone) {
  const now = minuteOfWeek(date, timeZone);
  let soonest = Infinity;
  for (const windows of Object.values(allowTimes)) {
    for (const { days, start, end } of windows) {
      for (const day of days) {
        for (const time of [start, end]) {
          const boundary = day * MINUTES_PER_DAY + time;
          const ahead = (boundary - now + MINUTES_PER_WEEK - 1) % MINUTES_PER_WEEK + 1;
          soonest = Math.min(soonest, ahead);
        }
      }
    }
  }
  if (soonest === Infinity) return null;
  const startOfMinute = date.getTime() - (date.getTime() % 60000);
  return startOfMinute + soonest * 60000;
}
