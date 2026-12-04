import { describe, expect, it } from 'vitest';
import { amountsIn } from './document-amounts.js';
import { dayInText, moveDay, resolveDay, resolveEarlierEvent } from './document-dates.js';
import {
  buildDocumentReviewContext,
  type DocumentForPrompt,
  type DocumentReviewContextInput,
} from './document-review.context.js';
import type { DocumentReviewOutput } from './document-review.output-schema.js';
import { MAX_DOCUMENT_PROPOSALS, planDocumentReview } from './document-review.plan.js';
import type { PlanState } from './plan-shared.js';
import { cutShift } from './plan-teams.js';

// The Kerstmarkt of Saturday 19 December 2026, 14:00–23:00 in Brussels.
const TODAY = '2026-10-01';
const state = (more: Partial<PlanState> = {}): PlanState => ({
  today: TODAY,
  event: {
    startsAt: new Date('2026-12-19T13:00:00Z'),
    endsAt: new Date('2026-12-19T22:00:00Z'),
    setupStartsAt: null,
    teardownEndsAt: null,
    description: null,
    location: null,
    expectedAttendance: null,
  },
  audience: null,
  members: [
    { userId: 'jan', name: 'Jan Peeters' },
    { userId: 'lotte', name: 'Lotte Claes' },
    { userId: 'lotte-2', name: 'Lotte Maes' },
  ],
  memberRefs: new Map([
    ['U1', 'jan'],
    ['U2', 'lotte'],
    ['U3', 'lotte-2'],
  ]),
  taskTitles: [],
  teamNames: [],
  budgetLines: [],
  suppliers: [],
  ...more,
});

const doc = (
  name: string,
  subject: DocumentForPrompt['subject'],
  texts: string[],
): DocumentForPrompt => ({
  uploadId: `upload-${name}`,
  name,
  subject,
  records: texts.map((text, index) => ({ location: { type: 'line', line: index + 1 }, text })),
});

const contextInput = (
  documents: DocumentForPrompt[],
  context: string | null = null,
): DocumentReviewContextInput => ({
  language: 'nl-BE',
  today: TODAY,
  reviewId: 'review-1',
  event: {
    name: 'Kerstmarkt 2026',
    eventType: 'market',
    startDate: '2026-12-19',
    startTime: '14:00',
    endDate: '2026-12-19',
    endTime: '23:00',
  },
  members: state().members,
  context,
  documents,
});
const refsOf = (documents: DocumentForPrompt[], context: string | null = null) =>
  buildDocumentReviewContext(contextInput(documents, context)).refs;

type Task = DocumentReviewOutput['tasks']['tasks'][number];
const task = (more: Partial<Task> & Pick<Task, 'title' | 'cites'>): Task => ({
  kind: 'work',
  description: null,
  priority: 'medium',
  dueDate: null,
  before: null,
  time: null,
  done: false,
  assigneeRef: null,
  assigneeName: null,
  promotion: false,
  ...more,
});

function output(more: {
  event?: Partial<DocumentReviewOutput['event']>;
  tasks?: Task[];
  teams?: DocumentReviewOutput['planning']['teams'];
  lines?: DocumentReviewOutput['budget']['lines'];
  suppliers?: DocumentReviewOutput['budget']['suppliers'];
}): DocumentReviewOutput {
  return {
    event: {
      earlierEvents: [],
      description: null,
      location: null,
      expectedAttendance: null,
      buildUpStart: null,
      teardownEnd: null,
      audiences: null,
      audienceDescription: null,
      ages: null,
      region: null,
      entryPrice: null,
      pitch: null,
      promotionBudget: null,
      ...more.event,
    },
    tasks: { tasks: more.tasks ?? [] },
    planning: { teams: more.teams ?? [] },
    budget: { lines: more.lines ?? [], suppliers: more.suppliers ?? [] },
  };
}

const THIS = doc('verslag.txt', 'this_event', [
  'Jan regelt de tent tegen 1 december',
  'Tent: 350 euro',
  'Piet van de brouwerij, Lotte, Lotte Maes en Jantje helpen',
  'Opbouw vrijdag 18 december van 18 tot 22 uur',
]);
const EARLIER = doc('draaiboek 2025.txt', 'earlier_event', [
  'Kerstmarkt 13 december 2025',
  'Tent huren: 1 december',
  'Bar: Jan, Piet, An van 14 tot 18 uur',
  'Tent: 300 euro',
  'Opbouw vrijdag 12 december om 17u',
]);

describe('dates', () => {
  it('reads a day without a year as the one around the event', () => {
    expect(resolveDay('2025-12-01', null)).toBe('2025-12-01');
    expect(resolveDay('12-01', '2026-12-19')).toBe('2026-12-01');
    expect(resolveDay('01-10', '2026-12-19')).toBe('2027-01-10');
    expect(resolveDay('11-20', '2026-02-07')).toBe('2025-11-20');
    expect(resolveDay('12-01', null)).toBeNull();
    expect(resolveDay('02-30', '2026-12-19')).toBeNull();
    expect(resolveDay('2026-02-30', null)).toBeNull();
    expect(resolveDay('volgende week', '2026-12-19')).toBeNull();
    expect(resolveDay(null, '2026-12-19')).toBeNull();
  });

  it('reads a year that puts the day far from the event as day and month only', () => {
    expect(resolveDay('2025-10-01', '2025-12-13')).toBe('2025-10-01');
    expect(resolveDay('2026-10-01', '2025-12-13')).toBe('2025-10-01');
    expect(resolveDay('2024-12-12', '2025-12-13')).toBe('2025-12-12');
    expect(resolveDay('2027-01-10', '2026-12-19')).toBe('2027-01-10');
    expect(resolveDay('2028-01-10', '2026-12-19')).toBe('2027-01-10');
  });

  it('takes the last one before this event for an earlier event without a year', () => {
    expect(resolveEarlierEvent('12-13', '2026-12-19')).toBe('2025-12-13');
    expect(resolveEarlierEvent('09-13', '2026-12-19')).toBe('2026-09-13');
    expect(resolveEarlierEvent('12-24', '2026-12-19')).toBe('2025-12-24');
    expect(resolveEarlierEvent('2025-12-13', '2026-12-19')).toBe('2025-12-13');
    expect(resolveEarlierEvent('2027-01-01', '2026-12-19')).toBeNull();
    expect(resolveEarlierEvent(null, '2026-12-19')).toBeNull();
  });

  it('keeps the distance to the event', () => {
    expect(moveDay('2025-12-01', '2025-12-13', '2026-12-19')).toBe('2026-12-07');
    expect(moveDay('2025-12-14', '2025-12-13', '2026-12-19')).toBe('2026-12-20');
  });
});

describe('dayInText', () => {
  it.each([
    ['12-01', 'tegen 1 december'],
    ['2025-12-01', 'Tent huren: 1 dec.'],
    ['11-15', 'Jan vraagt de vergunning aan tegen 15/11'],
    ['12-05', 'op 05-12 leveren'],
    ['12-12', 'Opbouw vrijdag 12 december om 17u'],
  ])('%s stands in "%s"', (date, text) => {
    expect(dayInText(date, text)).toBe(true);
  });

  it.each([
    ['12-11', 'Opbouw vrijdag om 17u'],
    ['12-01', 'tegen 11 december'],
    ['12-01', 'op 1/11'],
    ['12-01', 'zaal 112'],
    [null, '1 december'],
  ])('%s does not stand in "%s"', (date, text) => {
    expect(dayInText(date, text)).toBe(false);
  });
});

describe('amountsIn', () => {
  it.each([
    ['Tent: € 350,-', 35_000],
    ['Tent | 1.234,50', 123_450],
    ['Tent | 1234.5', 123_450],
    ['totaal 1 234,50 euro', 123_450],
    ['1,234.50', 123_450],
    ['1.234', 123_400],
    ['€12,5', 1_250],
  ])('%s holds %i cents', (text, cents) => {
    expect(amountsIn(text).has(cents)).toBe(true);
  });

  it('does not compute', () => {
    expect(amountsIn('10 x 25 euro').has(25_000)).toBe(false);
    expect(amountsIn('geen bedrag').size).toBe(0);
  });
});

describe('the sources', () => {
  it('numbers each document apart and says what it is about', () => {
    const { prompts, refs, memberRefs } = buildDocumentReviewContext(
      contextInput([THIS, EARLIER], 'Dit jaar geen tombola.'),
    );
    expect(prompts.tasks).toContain('[R] Dit jaar geen tombola.');
    expect(prompts.tasks).toContain('Document A: "verslag.txt", about this event');
    expect(prompts.tasks).toContain('[A1] Jan regelt de tent tegen 1 december');
    expect(prompts.tasks).toContain('Document B: "draaiboek 2025.txt", about an earlier event');
    expect(refs.get('B3')).toMatchObject({
      subject: 'earlier_event',
      document: 'B',
      citation: {
        type: 'document',
        id: 'upload-draaiboek 2025.txt',
        label: 'draaiboek 2025.txt, regel 3',
        quote: 'Bar: Jan, Piet, An van 14 tot 18 uur',
      },
    });
    expect(memberRefs.get('U1')).toBe('jan');
    // The same sources for every area, so the provider can reuse them.
    const sources = prompts.tasks.split('\n---\n')[0];
    expect(prompts.budget.split('\n---\n')[0]).toBe(sources);
  });
});

describe('tasks', () => {
  const planTasks = (
    tasks: Task[],
    documents = [THIS, EARLIER],
    event: Partial<DocumentReviewOutput['event']> = {},
    current = state(),
  ) => planDocumentReview(output({ tasks, event }), refsOf(documents, 'Toelichting'), current);
  const payloads = (...args: Parameters<typeof planTasks>) =>
    planTasks(...args).proposals.map(({ payload }) => payload);

  it('drops what cites nothing, or something that does not exist', () => {
    const plan = planTasks([
      task({ title: 'Verzonnen', cites: [] }),
      task({ title: 'Onbekend', cites: ['A1', 'Z9'] }),
      task({ title: 'Tent huren', cites: ['[A1]'] }),
    ]);
    expect(plan.proposals.map(({ title }) => title)).toEqual(['Tent huren']);
    expect(plan.dropped).toHaveLength(2);
  });

  it('assigns from a document about this event', () => {
    const [jan, piet, lotte, full, ref] = payloads([
      task({ title: 'a', cites: ['A1'], assigneeName: 'Jan' }),
      task({ title: 'b', cites: ['A3'], assigneeName: 'Piet van de brouwerij' }),
      // Two members are called Lotte: nobody, also when the model picked one.
      task({ title: 'c', cites: ['A3'], assigneeName: 'lotte', assigneeRef: 'U2' }),
      task({ title: 'd', cites: ['A3'], assigneeName: 'Lotte Maes' }),
      task({ title: 'e', cites: ['A3'], assigneeName: 'Jantje', assigneeRef: 'U1' }),
    ]);
    expect(jan).toMatchObject({ assignee: { userId: 'jan', name: 'Jan Peeters' } });
    expect(piet).toMatchObject({ assignee: { userId: null, name: 'Piet van de brouwerij' } });
    expect(lotte).toMatchObject({ assignee: null });
    expect(full).toMatchObject({ assignee: { userId: 'lotte-2' } });
    expect(ref).toMatchObject({ assignee: { userId: 'jan' } });
  });

  it('takes no name that the cited text does not have', () => {
    expect(
      payloads([
        task({ title: 'a', cites: ['A2'], assigneeName: 'Jan Peeters', assigneeRef: 'U1' }),
        task({ title: 'b', cites: ['A2'], assigneeRef: 'U1' }),
        task({ title: 'c', cites: ['B3'], assigneeName: 'Jef' }),
      ]),
    ).toMatchObject([
      { assignee: null },
      { assignee: null },
      { assignee: null, description: null },
    ]);
  });

  it('takes a line of the program for a task only when it names a person', () => {
    const plan = planDocumentReview(
      output({
        tasks: [
          task({ title: 'Deuren open', cites: ['B1'], kind: 'program' }),
          task({ title: 'Ijs halen', cites: ['B3'], kind: 'program', assigneeName: 'Piet' }),
        ],
      }),
      refsOf([THIS, EARLIER]),
      state(),
    );
    expect(plan.proposals.map(({ title }) => title)).toEqual(['Ijs halen']);
    expect(plan.notTaken.map(({ title }) => title)).toEqual(['Programma (1 regel)']);
  });

  it('only remembers who did it at an earlier event, and never takes it for done', () => {
    const [payload] = payloads([
      task({
        title: 'Tent huren',
        cites: ['B2', 'B3'],
        assigneeName: 'Jan',
        description: 'Met zijwanden',
        done: true,
      }),
    ]);
    expect(payload).toMatchObject({
      assignee: null,
      status: 'todo',
      description: 'Met zijwanden\nVorige keer: Jan',
    });
    expect(payloads([task({ title: 'x', cites: ['A1'], done: true })])[0]).toMatchObject({
      status: 'done',
    });
  });

  it('takes no date that the cited text does not say', () => {
    expect(
      payloads([
        task({ title: 'a', cites: ['A1'], dueDate: '12-02' }),
        task({ title: 'b', cites: ['A3'], dueDate: '2026-12-01' }),
      ]),
    ).toMatchObject([{ dueDate: null }, { dueDate: null }]);
  });

  it('moves the dates of an earlier event, when its own date is known', () => {
    const tent = task({ title: 'Tent huren', cites: ['B2'], dueDate: '12-01' });
    const earlierEvents = [{ document: 'B', date: '2025-12-13', cites: ['B1'] }];
    expect(payloads([tent], [THIS, EARLIER], { earlierEvents })[0]).toMatchObject({
      dueDate: '2026-12-07',
    });
    expect(payloads([tent])[0]).toMatchObject({ dueDate: null });
  });

  it('moves a date of an earlier event only once when the model gave it the wrong year', () => {
    const tent = task({ title: 'Tent huren', cites: ['B2'], dueDate: '2026-12-01' });
    const earlierEvents = [{ document: 'B', date: '2025-12-13', cites: ['B1'] }];
    expect(payloads([tent], [THIS, EARLIER], { earlierEvents })[0]).toMatchObject({
      dueDate: '2026-12-07',
    });
  });

  it('keeps the dates of this event, and drops those already past', () => {
    const [soon, past, before, step] = payloads([
      task({ title: 'a', cites: ['A1'], dueDate: '12-01' }),
      task({ title: 'b', cites: ['A1'], dueDate: '2026-09-01' }),
      task({ title: 'c', cites: ['A1'], before: { count: 2, unit: 'weeks' } }),
      task({ title: 'Ijs halen', cites: ['A1'], time: '21u', description: 'Bij de bakker' }),
    ]);
    expect(soon).toMatchObject({ dueDate: '2026-12-01' });
    expect(past).toMatchObject({ dueDate: null });
    expect(before).toMatchObject({ dueDate: '2026-12-05' });
    expect(step).toMatchObject({
      dueDate: '2026-12-19',
      description: 'Om 21:00.\nBij de bakker',
    });
  });

  it('makes one of a task found twice: this event goes before an earlier one', () => {
    const plan = planTasks([
      task({ title: 'Tent huren', cites: ['B2'], priority: 'low', assigneeName: 'An' }),
      task({ title: 'tent  huren', cites: ['A1'], priority: 'high', assigneeName: 'Jan' }),
    ]);
    expect(plan.proposals).toHaveLength(1);
    expect(plan.proposals[0]).toMatchObject({
      payload: { priority: 'high', assignee: { userId: 'jan' } },
      citations: [{ label: 'verslag.txt, regel 1' }, { label: 'draaiboek 2025.txt, regel 2' }],
    });
  });

  it('says which tasks are there already, and what is only the program', () => {
    const plan = planDocumentReview(
      output({
        tasks: [
          task({ title: 'Tent huren', cites: ['A1'] }),
          task({ title: 'Deuren', cites: ['B1'], kind: 'program' }),
          task({ title: 'Optreden', cites: ['B2'], kind: 'program' }),
          task({ title: 'Bar', cites: ['B3'], kind: 'shift', assigneeName: 'Jan' }),
        ],
      }),
      refsOf([THIS, EARLIER]),
      state({ taskTitles: ['Tent Huren'] }),
    );
    expect(plan.proposals).toEqual([]);
    expect(plan.notTaken).toMatchObject([
      { title: 'Tent huren', reason: 'already_there' },
      { title: 'Programma (2 regels)', reason: 'timetable' },
    ]);
  });
});

describe('teams and shifts', () => {
  type Team = DocumentReviewOutput['planning']['teams'][number];
  const team = (name: string, shifts: Partial<Team['shifts'][number]>[], cites = ['A1']): Team => ({
    name,
    description: null,
    meetingPoint: null,
    cites,
    shifts: shifts.map((shift) => ({
      date: null,
      start: '14:00',
      end: '18:00',
      people: 2,
      cites,
      ...shift,
    })),
  });
  const planTeams = (
    teams: Team[],
    event: Partial<DocumentReviewOutput['event']> = {},
    current = state(),
  ) => planDocumentReview(output({ teams, event }), refsOf([THIS, EARLIER]), current);

  it('puts a shift without a day on the first day, and cuts it to the hours', () => {
    const plan = planTeams([
      team('Bar', [{ people: 3 }, { start: '22:00', end: '01:00', people: null }]),
    ]);
    expect(plan.proposals[0]?.payload).toMatchObject({
      type: 'team',
      name: 'Bar',
      shifts: [
        {
          startsAt: '2026-12-19T13:00:00.000Z',
          endsAt: '2026-12-19T17:00:00.000Z',
          capacity: 3,
          requested: null,
        },
        {
          startsAt: '2026-12-19T21:00:00.000Z',
          endsAt: '2026-12-19T22:00:00.000Z',
          capacity: 1,
          requested: {
            startsAt: '2026-12-19T21:00:00.000Z',
            endsAt: '2026-12-20T00:00:00.000Z',
          },
        },
      ],
    });
  });

  it('moves the shifts of an earlier event by whole days', () => {
    const plan = planTeams(
      [team('Opbouw', [{ date: '12-12', start: '18:00', end: '22:00' }], ['B5'])],
      {
        earlierEvents: [{ document: 'Document B', date: '2025-12-13', cites: ['B1'] }],
        buildUpStart: { date: '12-12', time: '17:00', cites: ['B5'] },
      },
    );
    expect(plan.proposals.map(({ payload }) => payload)).toMatchObject([
      { type: 'event_field', field: 'setupStartsAt', value: '2026-12-18T16:00:00.000Z' },
      { type: 'team', shifts: [{ startsAt: '2026-12-18T17:00:00.000Z' }] },
    ]);
  });

  it('keeps the build-up of an earlier event when the model gave it the wrong year', () => {
    const plan = planTeams([], {
      earlierEvents: [{ document: 'Document B', date: '2025-12-13', cites: ['B1'] }],
      buildUpStart: { date: '2026-12-12', time: '17:00', cites: ['B5'] },
    });
    expect(plan.proposals.map(({ payload }) => payload)).toMatchObject([
      { type: 'event_field', field: 'setupStartsAt', value: '2026-12-18T16:00:00.000Z' },
    ]);
  });

  it('says what it could not plan', () => {
    const plan = planTeams(
      [
        team('Opbouw', [{ date: '2026-12-18', start: '18:00', end: '22:00' }], ['A4']),
        team('Kassa', [{ end: null }]),
        team('EHBO', []),
        team('Bar', [{}]),
        team('Verzonnen', [{}], []),
      ],
      {},
      state({ teamNames: ['bar'] }),
    );
    expect(plan.proposals).toEqual([]);
    expect(plan.notTaken.map(({ title, reason }) => [title, reason])).toEqual([
      ['Opbouw, 2026-12-18 18:00–22:00', 'outside_hours'],
      ['Kassa, 14:00', 'no_times'],
      ['EHBO', 'no_times'],
      ['Bar', 'already_there'],
    ]);
    expect(plan.dropped).toEqual(['team: Verzonnen']);
  });

  it('adds up one team in two lines, and lets this event decide over an earlier one', () => {
    const two = planTeams([team('Bar', [{}]), team('bar', [{ start: '18:00', end: '22:00' }])]);
    expect(two.proposals).toHaveLength(1);
    expect(two.proposals[0]?.payload).toMatchObject({ shifts: [{}, {}] });

    const mixed = planTeams([
      team('Bar', [{ start: '15:00', end: '19:00' }], ['B3']),
      team('Bar', [{}], ['A1']),
    ]);
    expect(mixed.proposals[0]?.payload).toMatchObject({
      shifts: [{ startsAt: '2026-12-19T13:00:00.000Z' }],
    });
    expect(mixed.proposals[0]?.citations).toHaveLength(2);
  });

  it('cuts a shift again when the build-up is not added', () => {
    const hours = {
      startsAt: new Date('2026-12-19T13:00:00Z'),
      endsAt: new Date('2026-12-19T22:00:00Z'),
    };
    const shift = (startsAt: string, endsAt: string) => ({ startsAt, endsAt, requested: null });
    expect(cutShift(shift('2026-12-19T11:00:00Z', '2026-12-19T15:00:00Z'), hours)).toEqual({
      startsAt: hours.startsAt,
      endsAt: new Date('2026-12-19T15:00:00Z'),
    });
    expect(cutShift(shift('2026-12-19T11:00:00Z', '2026-12-19T13:30:00Z'), hours)).toBeNull();
    expect(cutShift(shift('2026-12-18T11:00:00Z', '2026-12-18T13:30:00Z'), hours)).toBeNull();
    // Short by itself is fine.
    expect(cutShift(shift('2026-12-19T13:00:00Z', '2026-12-19T13:30:00Z'), hours)).toEqual({
      startsAt: hours.startsAt,
      endsAt: new Date('2026-12-19T13:30:00Z'),
    });
  });
});

describe('budget and suppliers', () => {
  type Line = DocumentReviewOutput['budget']['lines'][number];
  const line = (more: Partial<Line> & Pick<Line, 'title' | 'cites'>): Line => ({
    type: 'expense',
    amount: 350,
    notes: null,
    supplier: null,
    ...more,
  });
  const planBudget = (
    lines: Line[],
    suppliers: DocumentReviewOutput['budget']['suppliers'] = [],
    current = state(),
  ) => planDocumentReview(output({ lines, suppliers }), refsOf([THIS, EARLIER]), current);

  it('only takes an amount that stands in the cited text', () => {
    const plan = planBudget([
      line({ title: 'Tent', cites: ['A2'] }),
      line({ title: 'Geschat', cites: ['A1'] }),
      line({ title: 'Zonder', cites: ['A2'], amount: null }),
    ]);
    expect(plan.proposals.map(({ payload }) => payload)).toMatchObject([
      { type: 'budget_line', title: 'Tent', estimatedCents: 35_000, supplier: null },
    ]);
    expect(plan.notTaken.map(({ title, reason }) => [title, reason])).toEqual([
      ['Geschat', 'no_amount'],
      ['Zonder', 'no_amount'],
    ]);
  });

  it('lets this event decide the amount, and keeps two of the same name apart', () => {
    const merged = planBudget([
      line({ title: 'Tent', cites: ['B4'], amount: 300 }),
      line({ title: 'tent', cites: ['A2'] }),
    ]);
    expect(merged.proposals).toHaveLength(1);
    expect(merged.proposals[0]).toMatchObject({
      payload: { estimatedCents: 35_000 },
      citations: [{}, {}],
    });

    const rows = doc('kosten.csv', 'this_event', ['Drank | 100', 'Drank | 250']);
    const both = planDocumentReview(
      output({
        lines: [
          line({ title: 'Drank', cites: ['A1'], amount: 100 }),
          line({ title: 'Drank', cites: ['A2'], amount: 250 }),
        ],
      }),
      refsOf([rows]),
      state(),
    );
    expect(both.proposals.map(({ payload }) => payload)).toMatchObject([
      { estimatedCents: 10_000 },
      { estimatedCents: 25_000 },
    ]);
    expect(new Set(both.proposals.map(({ dedupKey }) => dedupKey)).size).toBe(2);
  });

  it('reuses a known supplier and proposes a new one with valid contact details', () => {
    const plan = planBudget(
      [
        line({ title: 'Tent', cites: ['A2'], supplier: 'Tentpalace' }),
        line({ title: 'Drank', cites: ['A2'], supplier: 'brouwerij DE PLUKKER' }),
        line({ title: 'Geluid', cites: ['A2'], supplier: 'Oude Klank' }),
      ],
      [
        {
          name: 'tentpalace',
          category: 'tents_and_furniture',
          contactName: 'Els',
          email: 'geen adres',
          phone: '050 12 34 56',
          website: 'tentpalace.be',
          cites: ['A2'],
        },
      ],
      state({
        suppliers: [
          { id: 'sup-1', name: 'Brouwerij De Plukker', archived: false },
          { id: 'sup-2', name: 'Oude klank', archived: true },
        ],
      }),
    );
    const payloads = plan.proposals.map(({ payload }) => payload);
    expect(payloads).toMatchObject([
      { title: 'Tent', supplier: { id: null, name: 'Tentpalace', archived: false } },
      { title: 'Drank', supplier: { id: 'sup-1', name: 'Brouwerij De Plukker' } },
      { title: 'Geluid', supplier: { id: 'sup-2', archived: true } },
      {
        type: 'supplier',
        name: 'tentpalace',
        category: 'tents_and_furniture',
        contactName: 'Els',
        email: null,
        phone: '050 12 34 56',
        website: 'https://tentpalace.be',
      },
    ]);
    expect(payloads).toHaveLength(4);
  });

  it('proposes a supplier that only a line names', () => {
    const plan = planBudget([line({ title: 'Tent', cites: ['A2'], supplier: 'Nieuw' })]);
    expect(plan.proposals.map(({ payload }) => payload)).toMatchObject([
      { type: 'budget_line' },
      { type: 'supplier', name: 'Nieuw', category: 'other' },
    ]);
  });
});

describe('the event and its Publiek', () => {
  const filled = {
    description: { value: 'Een kerstmarkt.', cites: ['A1'] },
    location: { value: 'Dorpsplein', cites: ['A1'] },
    expectedAttendance: { value: 800, cites: ['A1'] },
    audiences: { values: ['families' as const], cites: ['A1'] },
    ages: { min: 16, max: 10, cites: ['A1'] },
    entryPrice: { value: 0, cites: ['A1'] },
    promotionBudget: { value: 350, cites: ['A2'] },
  };
  const plan = (current = state(), documents = [THIS, EARLIER]) =>
    planDocumentReview(output({ event: filled }), refsOf(documents), current);

  it('proposes what is still empty', () => {
    expect(plan().proposals.map(({ payload }) => payload)).toEqual([
      { type: 'event_field', field: 'description', value: 'Een kerstmarkt.' },
      { type: 'event_field', field: 'location', value: 'Dorpsplein' },
      { type: 'event_field', field: 'expectedAttendance', value: '800' },
      { type: 'audience', field: 'audiences', value: ['families'] },
      { type: 'audience', field: 'promotionBudgetCents', value: 35_000 },
    ]);
  });

  it('takes free entry only when the text says so', () => {
    const free = doc('flyer.txt', 'this_event', ['Gratis inkom', 'x']);
    expect(plan(state(), [free]).proposals.map(({ payload }) => payload)).toContainEqual({
      type: 'audience',
      field: 'entryPriceCents',
      value: 0,
    });
  });

  it('leaves what the organizer filled in', () => {
    const current = state({
      event: { ...state().event, location: 'Kerkplein' },
      audience: {
        audiences: ['seniors'],
        description: null,
        ageMin: null,
        ageMax: null,
        region: null,
        entryPriceCents: null,
        pitch: null,
        promotionBudgetCents: null,
      },
    });
    expect(plan(current).notTaken.map(({ title, reason }) => [title, reason])).toEqual([
      ['Locatie', 'already_there'],
      ['Doelgroepen', 'already_there'],
    ]);
  });

  it('refuses a build-up after the start or far before it', () => {
    const times = (date: string, time: string) =>
      planDocumentReview(
        output({ event: { buildUpStart: { date, time, cites: ['A4'] } } }),
        refsOf([THIS]),
        state(),
      ).proposals;
    expect(times('2026-12-18', '17u')).toHaveLength(1);
    expect(times('2026-12-19', '15:00')).toEqual([]);
    expect(times('2026-11-01', '15:00')).toEqual([]);
  });
});

describe('the limit', () => {
  it('cuts the longest area first and says how much fell off', () => {
    const many = Array.from({ length: 150 }, (_, i) => task({ title: `Taak ${i}`, cites: ['A1'] }));
    const plan = planDocumentReview(
      output({
        tasks: many,
        event: { location: { value: 'Dorpsplein', cites: ['A1'] } },
      }),
      refsOf([THIS]),
      state(),
    );
    expect(plan.proposals).toHaveLength(MAX_DOCUMENT_PROPOSALS);
    expect(plan.leftOut).toBe(51);
    expect(plan.proposals[0]?.title).toBe('Locatie');
  });
});
