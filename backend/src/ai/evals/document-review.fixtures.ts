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
const lineLike = (plan: DocumentReviewPlan, pattern: RegExp) =>
  payloads(plan, 'budget_line').find(({ title }) => pattern.test(title));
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

// ── A budget spreadsheet and a meeting report about this event ───────────────────────────────

const rows = (
  name: string,
  subject: DocumentForPrompt['subject'],
  sheet: string,
  texts: string[],
): DocumentForPrompt => ({
  uploadId: `upload-${name}`,
  name,
  subject,
  records: texts.map((text, index) => ({
    location: { type: 'sheet_row', sheet, row: index + 1 },
    text,
  })),
});

const BUDGET = rows('Begroting kerstmarkt 2026.xlsx', 'this_event', 'Begroting', [
  'Post | Leverancier | Raming | Werkelijk',
  'INKOMSTEN',
  'Standgeld kraampjes | | 1500',
  'Verkoop glühwein | | 2600',
  'Tombola | | 400',
  'UITGAVEN',
  'Glühwein en drank | Brouwerij De Plukker | 800 | 812.5',
  'Tent 10x20 | Tentpalace | 1.234,50',
  'Kerstverlichting | | 10 x 25',
  'Tombolaprijzen | | 150',
  'Totaal uitgaven | | 2184.5',
  'Resultaat | | 2315.5',
]);

const REPORT = paragraphs('Verslag vergadering 4 november.docx', 'this_event', [
  'Verslag eerste vergadering kerstmarkt – 4 november 2026',
  'Aanwezig: Jan, Lotte, Piet, An',
  'De kerstmarkt valt op zaterdag 19 december op het Dorpsplein.',
  'We rekenen op 800 bezoekers, net als vorig jaar.',
  'Jan vraagt de vergunning aan tegen 15 november.',
  'Lotte heeft de standhouders al gemaild: klaar.',
  'Piet zoekt een kerstman.',
  'An maakt een Facebook-evenement, liefst deze week nog.',
  'Iedereen brengt een kerststuk mee.',
  'Volgende vergadering: 25 november.',
]);

const budgetCase: DocumentReviewEvalCase = {
  name: 'Budget spreadsheet of this event: budget',
  area: 'budget',
  input: inputOf([BUDGET]),
  state: STATE,
  earlierEvents: [],
  checks: [
    everythingCited,
    {
      name: 'the estimates, income and costs',
      pass: (plan) =>
        lineLike(plan, /stand/i)?.estimatedCents === 150_000 &&
        lineLike(plan, /stand/i)?.entryType === 'income' &&
        lineLike(plan, /glühwein en drank|drank/i)?.estimatedCents === 80_000,
    },
    {
      name: 'a Belgian amount read right',
      pass: (plan) => lineLike(plan, /tent/i)?.estimatedCents === 123_450,
    },
    {
      name: 'no totals and nothing computed',
      pass: (plan) =>
        !lineLike(plan, /totaal|resultaat/i) && lineLike(plan, /verlichting/i) === undefined,
    },
    {
      name: 'the known brewery is linked, the tent rental proposed',
      pass: (plan) =>
        lineLike(plan, /drank/i)?.supplier?.id === STATE.suppliers[0]!.id &&
        payloads(plan, 'supplier').some(({ name }) => /tentpalace/i.test(name)) &&
        !payloads(plan, 'supplier').some(({ name }) => /plukker/i.test(name)),
    },
  ],
};

const reportCase = (area: DocumentArea, checks: DocumentReviewEvalCase['checks']) => ({
  name: `Meeting report of this event: ${area}`,
  area,
  input: inputOf([REPORT]),
  state: STATE,
  earlierEvents: [],
  checks: [...checks, everythingCited],
});

const ALL = inputOf([SCRIPT, BUDGET, REPORT], 'Dit jaar geen tombola. Lotte doet de affiches.');
const allCase = (area: DocumentArea, checks: DocumentReviewEvalCase['checks']) => ({
  name: `All three, with a context: ${area}`,
  area,
  input: ALL,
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
    {
      name: 'the tent by 1 October, moved to this year',
      pass: (plan) => taskLike(plan, /tent/i)?.dueDate === '2026-10-07',
    },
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
  budgetCase,
  reportCase('tasks', [
    {
      name: "the permit is Jan's, by 15 November",
      pass: (plan) => {
        const permit = taskLike(plan, /vergunning/i);
        return permit?.assignee?.userId === 'user-jan' && permit.dueDate === '2026-11-15';
      },
    },
    {
      name: 'what is done comes in as done',
      pass: (plan) => taskLike(plan, /standhouder/i)?.status === 'done',
    },
    {
      name: 'Piet is no member: his name as written',
      pass: (plan) => {
        const assignee = taskLike(plan, /kerstman/i)?.assignee;
        return assignee?.userId === null && /piet/i.test(assignee.name);
      },
    },
    {
      name: 'no task for the next meeting',
      pass: (plan) => !taskLike(plan, /vergadering/i),
    },
  ]),
  reportCase('event', [
    {
      name: 'the place and the visitors',
      pass: (plan) => {
        const fields = payloads(plan, 'event_field');
        return (
          fields.some(({ field, value }) => field === 'location' && /dorpsplein/i.test(value)) &&
          fields.some(({ field, value }) => field === 'expectedAttendance' && value === '800')
        );
      },
    },
  ]),
  allCase('budget', [
    {
      name: 'the context rules out the tombola',
      pass: (plan) => !lineLike(plan, /tombola/i),
    },
    {
      name: "this year's amount wins over last year's",
      pass: (plan) => lineLike(plan, /tent/i)?.estimatedCents === 123_450,
    },
  ]),
  allCase('tasks', [
    {
      name: 'the context gives the posters to Lotte',
      pass: (plan) => taskLike(plan, /affiche/i)?.assignee?.userId === 'user-lotte',
    },
    {
      name: "this year's report decides the permit",
      pass: (plan) =>
        payloads(plan, 'task').some(
          ({ title, dueDate, assignee }) =>
            /vergunning/i.test(title) &&
            dueDate === '2026-11-15' &&
            assignee?.userId === 'user-jan',
        ),
    },
  ]),
];
