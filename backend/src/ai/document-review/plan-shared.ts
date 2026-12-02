import { brusselsDay } from '../../common/brussels-time.js';
import type { EventAudienceRow, EventRow, SourceSubject } from '../../db/schema/index.js';
import type { Citation, DocumentProposalPayload, NotTakenReason } from '../ai.types.js';
import { cleanRef, cleanRefs } from '../shared/cites.js';
import { dayInText, moveDay, resolveDay, resolveEarlierEvent } from './document-dates.js';
import type { SourceRef } from './document-review.context.js';
import type { EventAreaOutput } from './document-review.output-schema.js';

/** What the parts of the planner share. Pure. */

export interface PlanState {
  /** Brussels calendar day. */
  today: string;
  event: Pick<
    EventRow,
    | 'startsAt'
    | 'endsAt'
    | 'setupStartsAt'
    | 'teardownEndsAt'
    | 'description'
    | 'location'
    | 'expectedAttendance'
  >;
  audience: Pick<
    EventAudienceRow,
    | 'audiences'
    | 'description'
    | 'ageMin'
    | 'ageMax'
    | 'region'
    | 'entryPriceCents'
    | 'pitch'
    | 'promotionBudgetCents'
  > | null;
  members: readonly { userId: string; name: string }[];
  memberRefs: ReadonlyMap<string, string>;
  taskTitles: readonly string[];
  teamNames: readonly string[];
  budgetLines: readonly { type: 'income' | 'expense'; title: string }[];
  /** The organization's suppliers, archived ones included. */
  suppliers: readonly { id: string; name: string; archived: boolean }[];
}

export interface PlannedProposal {
  kind: 'document_proposal';
  dedupKey: string;
  title: string;
  explanation: string;
  payload: DocumentProposalPayload;
  citations: Citation[];
}

/** Something Mila read that can't be added, and why. */
export interface NotTaken {
  title: string;
  reason: NotTakenReason;
  citations: Citation[];
}

/** What an item is based on. */
export interface Ground {
  citations: Citation[];
  /** 0 for the organizer's own words, 1 for this event's documents, 2 for an earlier event's. */
  rank: 0 | 1 | 2;
  /** Only documents about an earlier event say it. */
  earlier: boolean;
  /** The letters of those documents, in the order cited. */
  earlierDocuments: string[];
  text: string;
}

const RANKS: Record<'request' | SourceSubject, 0 | 1 | 2> = {
  request: 0,
  this_event: 1,
  earlier_event: 2,
};

/** Nothing grounds an item that cites nothing, or a record that doesn't exist. */
export function groundOf(cites: string[], refs: ReadonlyMap<string, SourceRef>): Ground | null {
  const cited = cleanRefs(cites).map((ref) => refs.get(ref));
  if (cited.length === 0 || cited.some((ref) => ref === undefined)) return null;
  const sources = cited as SourceRef[];
  const rank = Math.min(...sources.map(({ subject }) => RANKS[subject])) as 0 | 1 | 2;
  return {
    citations: sources.map(({ citation }) => citation),
    rank,
    earlier: rank === 2,
    earlierDocuments: [
      ...new Set(
        sources.flatMap(({ subject, document }) =>
          subject === 'earlier_event' && document ? [document] : [],
        ),
      ),
    ],
    text: sources.map(({ text }) => text).join('\n'),
  };
}

/** The two grounds together: merging an item that was found twice. */
export function mergeCitations(a: readonly Citation[], b: readonly Citation[]): Citation[] {
  const key = ({ type, id, label }: Citation) => `${type}:${id}:${label}`;
  return [...new Map([...a, ...b].map((citation) => [key(citation), citation])).values()];
}

/** One line of text within a limit; null when empty. */
export function cleanLine(text: string | null | undefined, max: number): string | null {
  const line = text?.trim().replace(/\s+/g, ' ') ?? '';
  return line ? line.slice(0, max).trim() : null;
}

/** Text that may span lines, within a limit; null when empty. */
export const cleanBlock = (text: string | null | undefined, max: number): string | null =>
  text?.trim().slice(0, max).trim() || null;

/** Turns the dates of a document into days around this event. */
export interface Calendar {
  eventDay: string;
  /**
   * A date in an item's documents as a day for this event; null when the cited text doesn't say
   * it, or there is nothing to go by.
   */
  dayOf(date: string | null, ground: Ground): string | null;
}

/** The calendar, from what the model read about the earlier events. */
export function calendarOf(
  state: PlanState,
  earlierEvents: EventAreaOutput['earlierEvents'],
  refs: ReadonlyMap<string, SourceRef>,
): Calendar {
  const eventDay = brusselsDay(state.event.startsAt);
  const earlier = new Map<string, string>();
  for (const { document, date } of earlierEvents) {
    const letter = cleanRef(document)
      .replace(/^document\s+/i, '')
      .slice(0, 1)
      .toUpperCase();
    const known = [...refs.values()].some(
      (ref) => ref.document === letter && ref.subject === 'earlier_event',
    );
    const day = resolveEarlierEvent(date, eventDay);
    if (known && day && !earlier.has(letter)) earlier.set(letter, day);
  }
  return {
    eventDay,
    dayOf: (date, ground) => {
      if (!dayInText(date, ground.text)) return null;
      if (!ground.earlier) return resolveDay(date, eventDay);
      const earlierDay = ground.earlierDocuments
        .map((letter) => earlier.get(letter))
        .find((day) => day !== undefined);
      const day = earlierDay ? resolveDay(date, earlierDay) : null;
      return earlierDay && day ? moveDay(day, earlierDay, eventDay) : null;
    },
  };
}
