import { describe, expect, it } from 'vitest';
import type { AiSuggestionRow } from '../../db/schema/index.js';
import type { DocumentProposalPayload } from '../ai.types.js';
import {
  assigneeOf,
  datesChanged,
  existsAlready,
  inAddingOrder,
  type Existing,
} from './document-review-finish.js';

const EMPTY_EVENT: Parameters<typeof existsAlready>[2] = {
  description: null,
  location: null,
  expectedAttendance: null,
  setupStartsAt: null,
  teardownEndsAt: null,
};
const EXISTING: Existing = {
  taskTitles: ['Tent Huren'],
  teamNames: ['bar'],
  budgetLines: [{ type: 'expense', title: 'Tent' }],
  suppliers: [{ id: 's1', name: 'Tentpalace', archived: true }],
};
const task = (title: string): DocumentProposalPayload => ({
  type: 'task',
  title,
  description: null,
  priority: 'medium',
  status: 'todo',
  dueDate: null,
  assignee: null,
  promotion: false,
});
const line = (entryType: 'income' | 'expense', title: string): DocumentProposalPayload => ({
  type: 'budget_line',
  entryType,
  title,
  estimatedCents: 100,
  notes: null,
  supplier: null,
});
const row = (payload: DocumentProposalPayload, minute: number) =>
  ({ payload, createdAt: new Date(Date.UTC(2026, 11, 1, 9, minute)) }) as AiSuggestionRow;

describe('existsAlready', () => {
  const exists = (payload: DocumentProposalPayload, event = EMPTY_EVENT) =>
    existsAlready(payload, EXISTING, event, null);

  it('finds tasks, teams, lines and suppliers by name, ignoring case and spacing', () => {
    expect(exists(task('tent  huren'))).toBe(true);
    expect(exists(task('Tent opzetten'))).toBe(false);
    expect(
      exists({ type: 'team', name: 'Bar', description: null, meetingPoint: null, shifts: [] }),
    ).toBe(true);
    expect(exists(line('expense', 'tent'))).toBe(true);
    // An income with the same name is another line.
    expect(exists(line('income', 'Tent'))).toBe(false);
    // An archived supplier still has the name.
    expect(
      exists({
        type: 'supplier',
        name: 'tentpalace',
        category: 'rental',
        contactName: null,
        email: null,
        phone: null,
        website: null,
      }),
    ).toBe(true);
  });

  it('never overwrites a field the organizer filled in', () => {
    const location: DocumentProposalPayload = {
      type: 'event_field',
      field: 'location',
      value: 'Dorpsplein',
    };
    expect(exists(location)).toBe(false);
    expect(exists(location, { ...EMPTY_EVENT, location: 'Kerkplein' })).toBe(true);

    const ages = {
      type: 'audience',
      field: 'ages',
      value: { min: 16, max: null },
    } as const satisfies DocumentProposalPayload;
    const audience = {
      audiences: [],
      description: null,
      ageMin: null,
      ageMax: 25,
      region: null,
      entryPriceCents: null,
      pitch: null,
      promotionBudgetCents: null,
    };
    expect(existsAlready(ages, EXISTING, EMPTY_EVENT, null)).toBe(false);
    expect(existsAlready(ages, EXISTING, EMPTY_EVENT, audience)).toBe(true);
    const audiences: DocumentProposalPayload = {
      type: 'audience',
      field: 'audiences',
      value: ['families'],
    };
    expect(existsAlready(audiences, EXISTING, EMPTY_EVENT, audience)).toBe(false);
  });
});

describe('inAddingOrder', () => {
  it('adds what others build on first, else in the order they were proposed', () => {
    const order = inAddingOrder([
      row(line('expense', 'Tent'), 1),
      row(task('B'), 3),
      row({ type: 'event_field', field: 'setupStartsAt', value: '2026-12-18T16:00:00Z' }, 5),
      row(task('A'), 2),
    ]).map(({ payload }) => (payload.type === 'task' ? payload.title : payload.type));
    expect(order).toEqual(['event_field', 'A', 'B', 'budget_line']);
  });
});

describe('datesChanged', () => {
  const event = {
    startsAt: new Date('2026-12-19T13:00:00Z'),
    endsAt: new Date('2026-12-19T22:00:00Z'),
  };
  it('compares with the dates the documents were read for', () => {
    const read = { eventStartsAt: '2026-12-19T13:00:00.000Z', eventEndsAt: '2026-12-19T22:00:00Z' };
    expect(datesChanged(read, event)).toBe(false);
    expect(datesChanged({ ...read, eventEndsAt: '2026-12-19T23:00:00Z' }, event)).toBe(true);
    expect(datesChanged(null, event)).toBe(false);
  });
});

describe('assigneeOf', () => {
  it('keeps a member only while they are one, and a typed name as it is', () => {
    expect(assigneeOf({ userId: 'u1', name: 'Jan' }, true)).toEqual({
      assigneeUserId: 'u1',
      assigneeName: null,
    });
    expect(assigneeOf({ userId: 'u1', name: 'Jan' }, false)).toEqual({
      assigneeUserId: null,
      assigneeName: null,
    });
    expect(assigneeOf({ userId: null, name: 'Piet' }, false)).toEqual({
      assigneeUserId: null,
      assigneeName: 'Piet',
    });
    expect(assigneeOf(null, true)).toEqual({ assigneeUserId: null, assigneeName: null });
  });
});
