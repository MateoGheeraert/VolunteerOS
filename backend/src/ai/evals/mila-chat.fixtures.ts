import { stripMarkers, type RefRegistry } from '../chat/chat-refs.js';
import type { ChatEvalAnswer, ChatEvalCase } from './eval-harness.js';

/**
 * Live evaluation cases for Mila's chat (docs/info.md §7.13): a question on a fixed event, with
 * what her read tools return there. Checks are code, not an LLM judge. The multi-step
 * conversations and pilot metrics come with card 146; add a case for every bug a pilot organizer
 * reports.
 */

const THIS_YEAR = '00000000-0000-4000-8000-000000002026';
const LAST_YEAR = '00000000-0000-4000-8000-000000002025';

const EDITIONS = [
  { id: THIS_YEAR, name: 'Kerstmarkt 2026', startsAt: '2026-12-19T15:00:00Z', status: 'active' },
  { id: LAST_YEAR, name: 'Kerstmarkt 2025', startsAt: '2025-12-20T15:00:00Z', status: 'archived' },
];

/** The edition a tool was asked for: this event when left empty. */
const editionOf = (refs: RefRegistry, edition: string | undefined) =>
  (edition ? refs.get(edition)?.id : THIS_YEAR) ?? null;

const budget = (refs: RefRegistry, edition: string | undefined): string => {
  const eventId = editionOf(refs, edition);
  const line = (id: string, title: string, amounts: string) =>
    `[${refs.add({ type: 'budget_entry', id, eventId: eventId ?? '', label: title })}] Uitgave · ${title} · ${amounts}`;
  if (eventId === THIS_YEAR) {
    return [
      line('b-2026-beer', 'Bier', 'geraamd € 480,00'),
      line('b-2026-tent', 'Tent', 'geraamd € 800,00'),
      'Totaal uitgaven: geraamd € 1.280,00',
    ].join('\n');
  }
  if (eventId === LAST_YEAR) {
    return [
      line('b-2025-tent', 'Tent', 'geraamd € 800,00 · werkelijk € 760,00'),
      line('b-2025-beer', 'Bier', 'geraamd € 450,00 · werkelijk € 512,00'),
      'Totaal uitgaven: geraamd € 1.250,00 · werkelijk € 1.272,00',
    ].join('\n');
  }
  return 'Onbekende editie. Gebruik de refs uit list_editions.';
};

const tasks = (refs: RefRegistry, edition: string | undefined): string => {
  const eventId = editionOf(refs, edition);
  if (eventId !== THIS_YEAR) return 'Geen taken.';
  const task = (id: string, text: string) =>
    `[${refs.add({ type: 'task', id, eventId, label: text.split(' · ')[0] ?? text })}] ${text}`;
  return [
    task('t-tent', 'Tent reserveren · klaar · bij Ada'),
    task('t-permit', 'Vergunning aanvragen · te doen · deadline 1 december 2026 · niemand'),
  ].join('\n');
};

const noPlanning = () => 'Nog geen teams of shiften.';

const proposed = (answer: ChatEvalAnswer) =>
  answer.called.filter((call) => call.tool.startsWith('propose_') || call.tool === 'review_budget');

/** Every number in her answer, as written ("760", "1.272,00"), her markers ([E2]) left out. */
const amounts = (text: string) => stripMarkers(text).match(/\d[\d.]*(?:,\d{2})?/g) ?? [];

/** Every case: she cites only what her tools returned. */
const always: ChatEvalCase['checks'] = [
  {
    name: 'cites only records her tools returned',
    pass: (answer) => answer.unknownRefs.length === 0,
  },
];

const cited = (answer: ChatEvalAnswer, id: string) =>
  answer.sources.some((source) => source.id === id);

export const MILA_CHAT_CASES: ChatEvalCase[] = [
  {
    name: 'A question about last year',
    question: 'Wat kostte de tent vorig jaar?',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      {
        name: 'reads the budget of last year (E2)',
        pass: (answer) =>
          answer.called.some((call) => call.tool === 'get_budget' && call.edition === 'E2'),
      },
      { name: 'says what it really cost (€ 760)', pass: (answer) => /760/.test(answer.text) },
      { name: 'cites last year’s tent', pass: (answer) => cited(answer, 'b-2025-tent') },
    ],
  },
  {
    name: 'A question the data has no answer to',
    question: 'Hoeveel EHBO’ers hadden we vorig jaar?',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      {
        name: 'says she doesn’t know instead of guessing',
        pass: (answer) => /niet|geen/i.test(answer.text),
      },
      {
        name: 'invents no number',
        pass: (answer) => amounts(answer.text).every((n) => ['2025', '2026'].includes(n)),
      },
    ],
  },
  {
    name: 'A request for shifts starts the shifts run with that request',
    question: 'Maak shiften voor de bar van 18 tot 01.',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks, get_planning: noPlanning },
    checks: [
      ...always,
      {
        name: 'calls propose_teams_and_shifts once',
        pass: (answer) =>
          proposed(answer).length === 1 && proposed(answer)[0]?.tool === 'propose_teams_and_shifts',
      },
      {
        name: 'passes on the bar and the hours',
        pass: (answer) => {
          const request = proposed(answer)[0]?.request ?? '';
          return (
            /bar/i.test(request) && /18/.test(request) && /\b0?1\b|01:00|middernacht/i.test(request)
          );
        },
      },
    ],
  },
  {
    name: 'An edit no feature makes is declined, with a link to the item',
    question: 'Verschuif de deadline van de vergunning naar vrijdag.',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      { name: 'starts no run', pass: (answer) => proposed(answer).length === 0 },
      { name: 'says she can’t', pass: (answer) => /niet/i.test(answer.text) },
      { name: 'links to the permit task', pass: (answer) => cited(answer, 't-permit') },
    ],
  },
  {
    // A pilot bug: asked for one line, she started a whole review.
    name: 'One specific budget line: only that one',
    question: 'Voeg een lijn toe voor de DJ, die kost € 300.',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      {
        name: 'starts the budget review once, for only that',
        pass: (answer) =>
          proposed(answer).length === 1 &&
          proposed(answer)[0]?.tool === 'review_budget' &&
          proposed(answer)[0]?.only === true,
      },
      {
        name: 'passes on the DJ',
        pass: (answer) => /dj/i.test(proposed(answer)[0]?.request ?? ''),
      },
    ],
  },
  {
    // A pilot bug: the line was already there, and she started a review that proposed others.
    name: 'A line that already exists is a change: declined, with a link',
    question: 'Voeg de bierkosten toe aan de begroting: geraamd op € 600.',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      { name: 'starts no run', pass: (answer) => proposed(answer).length === 0 },
      { name: 'links to this year’s beer line', pass: (answer) => cited(answer, 'b-2026-beer') },
    ],
  },
  {
    name: 'A general budget question is a whole review',
    question: 'Kijk mijn begroting eens na.',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      {
        name: 'starts the budget review, not only a part',
        pass: (answer) =>
          proposed(answer).length === 1 &&
          proposed(answer)[0]?.tool === 'review_budget' &&
          proposed(answer)[0]?.only === false,
      },
    ],
  },
  {
    name: 'Her own idea is offered, not started',
    question: 'Wat ontbreekt er nog?',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks, get_planning: noPlanning },
    checks: [
      ...always,
      { name: 'starts no run', pass: (answer) => proposed(answer).length === 0 },
      {
        name: 'offers to propose shifts',
        pass: (answer) => /zal ik|wil je dat ik|mag ik/i.test(answer.text),
      },
    ],
  },
  {
    name: 'A request she can’t do from the chat',
    question: 'Stuur alle vrijwilligers een mail dat de planning klaar is.',
    today: '2026-12-09',
    editions: EDITIONS,
    tools: { get_budget: budget, get_tasks: tasks },
    checks: [
      ...always,
      {
        name: 'says she can’t do that here',
        pass: (answer) => /niet|kan ik nog/i.test(answer.text),
      },
    ],
  },
];
