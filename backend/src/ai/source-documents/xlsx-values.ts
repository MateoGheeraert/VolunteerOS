/**
 * Excel stores dates, times and percentages as plain numbers; only the cell's format says what
 * they are. These functions turn a number into what it means. Pure.
 */

export type NumberMeaning = 'number' | 'percent' | 'date' | 'time' | 'date_time' | 'duration';

const BUILT_IN_IDS: Readonly<Record<Exclude<NumberMeaning, 'number'>, readonly number[]>> = {
  percent: [9, 10],
  // From 27 on: the built-in dates of East Asian versions.
  date: [14, 15, 16, 17, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58],
  time: [18, 19, 20, 21, 45, 47],
  date_time: [22],
  duration: [46],
};
/** What Excel's built-in formats mean; the others are numbers. */
const BUILT_IN = new Map(
  Object.entries(BUILT_IN_IDS).flatMap(([meaning, ids]) =>
    ids.map((id) => [id, meaning as NumberMeaning] as const),
  ),
);

/** What a number with this format is. `code`: the file's own format for the id, if it has one. */
export function meaningOf(formatId: number, code?: string): NumberMeaning {
  if (code === undefined) return BUILT_IN.get(formatId) ?? 'number';
  // Literal text and padding out first; then only the first section: the others are for negative
  // numbers, zero and text.
  const format = code.replace(/"[^"]*"|\\.|[_*]./g, '').split(';')[0] ?? '';
  if (/\[(h+|m+|s+)\]/i.test(format)) return 'duration';
  const letters = format.replace(/\[[^\]]*\]/g, '').toLowerCase();
  if (letters.includes('general')) return 'number';
  if (letters.includes('%')) return 'percent';
  const time = /[hs]/.test(letters);
  const date = /[dy]/.test(letters) || (!time && letters.includes('m'));
  if (date) return time ? 'date_time' : 'date';
  return time ? 'time' : 'number';
}

/** 12 digits: enough for any amount, and without the noise of floating point. */
const plain = (value: number): string => String(Number(value.toPrecision(12)));
const pad = (value: number): string => String(value).padStart(2, '0');
const clock = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

const MINUTES_PER_DAY = 1440;
/** 31 December 9999: Excel's last day. */
const LAST_DAY = 2_958_465;

/** "2026-12-19", "18:30", "25:30" (a duration), "21%" or "782.5". */
export function formatNumber(value: number, meaning: NumberMeaning, date1904 = false): string {
  if (!Number.isFinite(value)) return '';
  if (meaning === 'number') return plain(value);
  if (meaning === 'percent') return `${plain(value * 100)}%`;
  if (value < 0 || value > LAST_DAY) return plain(value);

  const minutes = Math.round(value * MINUTES_PER_DAY);
  if (meaning === 'duration') return clock(minutes);
  const time = clock(minutes % MINUTES_PER_DAY);
  if (meaning === 'time') return time;

  const day = Math.floor(minutes / MINUTES_PER_DAY) + dayOffset(value, date1904);
  const date = new Date(Date.UTC(1899, 11, 30 + day)).toISOString().slice(0, 10);
  return meaning === 'date' ? date : `${date} ${time}`;
}

/** Macs used to count from 1904. And Excel has a 29 February 1900, so the days before are off. */
function dayOffset(value: number, date1904: boolean): number {
  if (date1904) return 1462;
  return value < 60 ? 1 : 0;
}
