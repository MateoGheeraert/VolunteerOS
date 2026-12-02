import { addDays, daysBetween } from '../../common/brussels-time.js';

/**
 * Dates as documents write them, and moving those of an earlier event to this one (docs/info.md
 * §7.12). The model only reads dates; all arithmetic is here. Pure.
 */

/** A date without a year is about the event when it falls this close to it. */
const DAYS_BEFORE = 300;
const DAYS_AFTER = 65;

const isDay = (day: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
};

/**
 * "2025-12-01", or "12-01" when the document gives no year: then the one around `anchor`, the day
 * of the event the document is about. Null when it isn't a date, or there is nothing to go by.
 */
export function resolveDay(text: string | null, anchor: string | null): string | null {
  const value = text?.trim() ?? '';
  if (isDay(value)) return value;
  if (!/^\d{2}-\d{2}$/.test(value) || !anchor) return null;
  const year = Number(anchor.slice(0, 4));
  return (
    [year, year - 1, year + 1]
      .map((candidate) => `${candidate}-${value}`)
      .filter(isDay)
      .find((day) => {
        const distance = daysBetween(anchor, day);
        return distance >= -DAYS_BEFORE && distance <= DAYS_AFTER;
      }) ?? null
  );
}

/** Without a year, a day this close before the event is about the event itself. */
const EARLIER_AT_LEAST_DAYS = 30;

/** The day an earlier event took place: without a year, the last one well before this event. */
export function resolveEarlierEvent(text: string | null, eventDay: string): string | null {
  const value = text?.trim() ?? '';
  if (isDay(value)) return value < eventDay ? value : null;
  const year = Number(eventDay.slice(0, 4));
  return (
    [year, year - 1]
      .map((candidate) => `${candidate}-${value}`)
      .filter(isDay)
      .find((day) => daysBetween(day, eventDay) >= EARLIER_AT_LEAST_DAYS) ?? null
  );
}

const MONTHS: readonly (readonly string[])[] = [
  ['januari', 'jan', 'january'],
  ['februari', 'feb', 'february'],
  ['maart', 'mrt', 'march', 'mar'],
  ['april', 'apr'],
  ['mei', 'may'],
  ['juni', 'jun', 'june'],
  ['juli', 'jul', 'july'],
  ['augustus', 'aug', 'august'],
  ['september', 'sep', 'sept'],
  ['oktober', 'okt', 'october', 'oct'],
  ['november', 'nov'],
  ['december', 'dec'],
];

/**
 * Whether the text says this day: its number with its month by name ("1 december", "1 dec.") or
 * by number ("1/12", "01-12"). A date the model worked out from a weekday or made up doesn't count.
 */
export function dayInText(date: string | null, text: string): boolean {
  const match = /(?:^|-)(\d{2})-(\d{2})$/.exec(date?.trim() ?? '');
  if (!match) return false;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const lower = text.toLowerCase();
  const names = (MONTHS[month - 1] ?? []).join('|');
  const byName = new RegExp(`(?<!\\d)0?${day}(?:ste|de|e|st|nd|rd|th)?\\s+(?:${names})\\b`);
  const byNumber = new RegExp(`(?<!\\d)0?${day}\\s*[/.-]\\s*0?${month}(?!\\d)`);
  return byName.test(lower) || byNumber.test(lower);
}

/** "8 weken ervoor" as days. */
export function daysOf(before: { count: number; unit: 'days' | 'weeks' | 'months' }): number {
  const perUnit = { days: 1, weeks: 7, months: 30 }[before.unit];
  return before.count * perUnit;
}

/** The same distance to this event as `day` has to the earlier one. */
export const moveDay = (day: string, earlierEventDay: string, eventDay: string): string =>
  addDays(eventDay, daysBetween(earlierEventDay, day));
