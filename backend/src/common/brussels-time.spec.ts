import { describe, expect, it } from 'vitest';
import {
  addDays,
  brusselsClock,
  brusselsDay,
  daysBetween,
  fromBrussels,
  startOfBrusselsMonth,
  todayInBrussels,
} from './brussels-time.js';

describe('todayInBrussels', () => {
  it('uses the Brussels calendar day', () => {
    // 23:30 UTC is already the next day in Brussels.
    expect(todayInBrussels(new Date('2026-11-18T23:30:00Z'))).toBe('2026-11-19');
  });
});

describe('startOfBrusselsMonth', () => {
  it('is midnight on the first in Brussels (winter time)', () => {
    expect(startOfBrusselsMonth(new Date('2026-11-19T10:00:00Z')).toISOString()).toBe(
      '2026-10-31T23:00:00.000Z',
    );
  });

  it('is midnight on the first in Brussels (summer time)', () => {
    expect(startOfBrusselsMonth(new Date('2026-07-15T10:00:00Z')).toISOString()).toBe(
      '2026-06-30T22:00:00.000Z',
    );
  });

  it('already counts the new month just after midnight in Brussels', () => {
    // 23:30 UTC on 30 Nov is 00:30 on 1 Dec in Brussels.
    expect(startOfBrusselsMonth(new Date('2026-11-30T23:30:00Z')).toISOString()).toBe(
      '2026-11-30T23:00:00.000Z',
    );
  });
});

describe('days and clock times', () => {
  it('follows Brussels across midnight and the summer time switch', () => {
    const at = new Date('2026-07-01T22:30:00Z');
    expect([brusselsDay(at), brusselsClock(at)]).toEqual(['2026-07-02', '00:30']);
    expect(fromBrussels('2026-07-02', '00:30')).toEqual(at);
    // The clock goes from 03:00 back to 02:00 on 25 October 2026.
    expect(fromBrussels('2026-10-25', '12:00').toISOString()).toBe('2026-10-25T11:00:00.000Z');
  });

  it('counts calendar days, whatever the length of the day', () => {
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
    expect(daysBetween('2026-10-26', '2026-10-24')).toBe(-2);
  });
});
