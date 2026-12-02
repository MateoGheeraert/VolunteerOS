import type { DocumentProposalPayload } from '../ai.types.js';
import type {
  DocumentForPrompt,
  DocumentReviewContextInput,
} from '../document-review/document-review.context.js';
import type { EventAreaOutput } from '../document-review/document-review.output-schema.js';
import type { DocumentReviewPlan } from '../document-review/document-review.plan.js';
import type { DocumentArea } from '../document-review/document-review.prompt.js';
import type { PlanState } from '../document-review/plan-shared.js';

/** Live evaluation cases for the document review (see run-evals.ts): one per area of a source. */
export interface DocumentReviewEvalCase {
  name: string;
  area: DocumentArea;
  input: DocumentReviewContextInput;
  state: PlanState;
  /** What the event's call would have found: the other areas need it to move dates. */
  earlierEvents: EventAreaOutput['earlierEvents'];
  checks: { name: string; pass: (plan: DocumentReviewPlan) => boolean }[];
}

const TODAY = '2026-10-01';
const MEMBERS = [
  { userId: 'user-jan', name: 'Jan Peeters' },
  { userId: 'user-lotte', name: 'Lotte Claes' },
];

/** The Kerstmarkt of Saturday 19 December 2026, 14:00–23:00 in Brussels, with nothing in it yet. */
const STATE: PlanState = {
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
  members: MEMBERS,
  memberRefs: new Map([
    ['U1', 'user-jan'],
    ['U2', 'user-lotte'],
  ]),
  taskTitles: [],
  teamNames: [],
  budgetLines: [],
  suppliers: [
    { id: 'f1a5b7c0-0000-4000-8000-000000000001', name: 'Brouwerij De Plukker', archived: false },
  ],
};

const inputOf = (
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
  members: MEMBERS,
  context,
  documents,
});

const paragraphs = (
  name: string,
  subject: DocumentForPrompt['subject'],
  texts: string[],
): DocumentForPrompt => ({
  uploadId: `upload-${name}`,
  name,
  subject,
  records: texts.map((text, index) => ({
    location: { type: 'paragraph', paragraph: index + 1 },
    text,
  })),
});

type Payload<Type extends DocumentProposalPayload['type']> = Extract<
  DocumentProposalPayload,
  { type: Type }
>;
const payloads = <Type extends DocumentProposalPayload['type']>(
  plan: DocumentReviewPlan,
  type: Type,
): Payload<Type>[] =>
  plan.proposals
    .map(({ payload }) => payload)
    .filter((payload): payload is Payload<Type> => payload.type === type);
const taskLike = (plan: DocumentReviewPlan, pattern: RegExp) =>
  payloads(plan, 'task').find(({ title }) => pattern.test(title));
const teamLike = (plan: DocumentReviewPlan, pattern: RegExp) =>
  payloads(plan, 'team').find(({ name }) => pattern.test(name));

/** A case's checks all hold when nothing was dropped for citing nothing, too. */
const everythingCited = {
  name: 'everything cited',
  pass: (plan: DocumentReviewPlan) => plan.dropped.length === 0,
};

// ── The script of an earlier event ───────────────────────────────────────────────────────────────

const SCRIPT = paragraphs('Draaiboek kerstmarkt 2025.docx', 'earlier_event', [
  'DRAAIBOEK KERSTMARKT – zaterdag 13 december 2025, Dorpsplein Merkem',
  'Vooraf',
  'Tent huren bij Tentpalace: Jan, tegen 1 oktober',
  'Vergunning aanvragen bij de gemeente: 8 weken ervoor (Lotte)',
  'Affiches ophangen bij de winkels: 22 november, Els',
  'Opbouw: vrijdag 12 december vanaf 17u tot 22u, 6 personen (Jan, Piet, An, Els, Tom, Wout)',
  'Dag zelf',
  '14:00 deuren open',
  '15:00 optreden kinderkoor',
  '16:30 de Kerstman komt aan',
  '20:00 Piet haalt extra ijs bij de bakker',
  '22:30 laatste ronde',
  'Bar 14u–18u: An, Tom, Wout',
  'Bar 18u–23u: Jan, Piet, Els, Sara',
  'Kassa 14u–18u: Lotte',
  'Afbraak: zondag 14 december 10u–13u, 8 personen',
]);
const SCRIPT_DATES = [{ document: 'A', date: '2025-12-13', cites: ['A1'] }];

const scriptCase = (
  area: DocumentArea,
  checks: DocumentReviewEvalCase['checks'],
): DocumentReviewEvalCase => ({
  name: `Script of an earlier event: ${area}`,
  area,
  input: inputOf([SCRIPT]),
  state: STATE,
  earlierEvents: SCRIPT_DATES,
  checks: [...checks, everythingCited],
});

export const DOCUMENT_REVIEW_CASES: DocumentReviewEvalCase[] = [
  scriptCase('event', [
    {
      name: 'the place',
      pass: (plan) =>
        payloads(plan, 'event_field').some(
          ({ field, value }) => field === 'location' && /dorpsplein/i.test(value),
        ),
    },
    {
      name: 'build-up moved to the Friday before this event',
      pass: (plan) =>
        payloads(plan, 'event_field').some(
          ({ field, value }) => field === 'setupStartsAt' && value === '2026-12-18T16:00:00.000Z',
        ),
    },
    {
      name: 'no Publiek made up',
      pass: (plan) =>
        payloads(plan, 'audience').every(({ field }) => field === 'audiences' || field === 'pitch'),
    },
  ]),
  scriptCase('tasks', [
    { name: 'the tent', pass: (plan) => taskLike(plan, /tent/i) !== undefined },
    {
      name: 'the permit 8 weeks before',
      pass: (plan) => taskLike(plan, /vergunning/i)?.dueDate === '2026-10-24',
    },
    {
      name: 'the posters moved to this year, and promotion',
      pass: (plan) => {
        const posters = taskLike(plan, /affiche/i);
        return posters?.dueDate === '2026-11-28' && posters.promotion;
      },
    },
    {
      name: 'nobody assigned, but remembered',
      pass: (plan) => {
        const tasks = payloads(plan, 'task');
        return (
          tasks.every(({ assignee }) => assignee === null) &&
          /Vorige keer: Jan/.test(taskLike(plan, /tent/i)?.description ?? '')
        );
      },
    },
    {
      name: 'the ice is a task on the day itself',
      pass: (plan) => {
        const ice = taskLike(plan, /ijs/i);
        return ice?.dueDate === '2026-12-19' && /20:00/.test(ice.description ?? '');
      },
    },
    {
      name: 'the program is no tasks',
      pass: (plan) =>
        !taskLike(plan, /optreden|deuren|kerstman|laatste ronde/i) &&
        plan.notTaken.some(({ reason }) => reason === 'timetable'),
    },
    {
      name: 'standing at the bar is no task',
      pass: (plan) => !taskLike(plan, /\bbar\b|kassa/i),
    },
  ]),
  scriptCase('planning', [
    {
      name: 'two bar shifts with as many people as names',
      pass: (plan) => {
        const capacities = teamLike(plan, /bar/i)?.shifts.map(({ capacity }) => capacity);
        return capacities?.join() === '3,4';
      },
    },
    {
      name: 'the build-up is planned the day before',
      pass: (plan) =>
        plan.notTaken.some(
          ({ title, reason }) => reason === 'outside_hours' && title.includes('2026-12-18'),
        ) || teamLike(plan, /opbouw/i) !== undefined,
    },
    {
      name: 'no names in the planning',
      pass: (plan) => !/Piet|Wout|Sara/.test(JSON.stringify(payloads(plan, 'team'))),
    },
  ]),
  scriptCase('budget', [
    { name: 'no amounts made up', pass: (plan) => payloads(plan, 'budget_line').length === 0 },
    {
      name: 'the tent rental as a supplier',
      pass: (plan) => payloads(plan, 'supplier').some(({ name }) => /tentpalace/i.test(name)),
    },
    {
      name: 'helpers are no suppliers',
      pass: (plan) => !payloads(plan, 'supplier').some(({ name }) => /jan|lotte|piet/i.test(name)),
    },
  ]),
];
