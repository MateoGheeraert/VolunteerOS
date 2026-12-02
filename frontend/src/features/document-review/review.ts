import type { DocumentProposal, DocumentReview } from '@/api/generated/types.gen';

/** The review's sections, in the order of the page (docs/info.md §7.12). */
export const SECTIONS = ['event', 'tasks', 'planning', 'promotion', 'budget', 'suppliers'] as const;
export type Section = (typeof SECTIONS)[number];

export function sectionOf({ payload }: DocumentProposal): Section {
  switch (payload.type) {
    case 'event_field':
    case 'audience':
      return 'event';
    case 'task':
      return payload.promotion ? 'promotion' : 'tasks';
    case 'team':
      return 'planning';
    case 'budget_line':
      return 'budget';
    case 'supplier':
      return 'suppliers';
  }
}

/** The proposals per section, leaving out sections without any. */
export function bySection(
  proposals: readonly DocumentProposal[],
): { section: Section; proposals: DocumentProposal[] }[] {
  return SECTIONS.map((section) => ({
    section,
    proposals: proposals.filter((proposal) => sectionOf(proposal) === section),
  })).filter(({ proposals: inSection }) => inSection.length > 0);
}

/** Names compare as the backend compares them (normalizeText): case and spacing don't count. */
const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
export const sameName = (a: string, b: string) => normalize(a) === normalize(b);

/** What the page shows: Mila reading, why she failed, the review, or that it is done. */
export type ReviewPhase = 'reading' | 'failed' | 'choosing' | 'finished';

export function phaseOf(review: Pick<DocumentReview, 'finishedAt' | 'run'>): ReviewPhase {
  if (review.finishedAt) return 'finished';
  const status = review.run?.status;
  if (!status || status === 'queued' || status === 'running') return 'reading';
  return status === 'failed' ? 'failed' : 'choosing';
}

/**
 * The supplier a budget line will get when finishing: one that exists, or the proposed one while it
 * stays on. An archived supplier is never linked.
 */
export function supplierOfLine(
  line: Extract<DocumentProposal['payload'], { type: 'budget_line' }>,
  proposals: readonly DocumentProposal[],
  off: ReadonlySet<string>,
): { name: string; state: 'existing' | 'new' | 'archived' | 'off' } | null {
  const { supplier } = line;
  if (!supplier) return null;
  if (supplier.archived) return { name: supplier.name, state: 'archived' };
  if (supplier.id) return { name: supplier.name, state: 'existing' };
  const proposed = proposals.find(
    ({ payload }) => payload.type === 'supplier' && sameName(payload.name, supplier.name),
  );
  return { name: supplier.name, state: proposed && !off.has(proposed.id) ? 'new' : 'off' };
}

interface Hours {
  startsAt: string;
  endsAt: string;
}

/**
 * The hours shifts may fall in once the review is finished: the event's own, widened by a
 * build-up or teardown that is proposed and still on.
 */
export function hoursAfter(
  review: Pick<DocumentReview, 'hours' | 'proposals'>,
  off: ReadonlySet<string>,
): Hours {
  const proposed = (field: 'setupStartsAt' | 'teardownEndsAt'): string | undefined => {
    for (const { id, payload } of review.proposals) {
      if (!off.has(id) && payload.type === 'event_field' && payload.field === field) {
        return payload.value;
      }
    }
    return undefined;
  };
  return {
    startsAt: proposed('setupStartsAt') ?? review.hours.startsAt,
    endsAt: proposed('teardownEndsAt') ?? review.hours.endsAt,
  };
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * What becomes of a proposed shift within those hours, as the backend decides it when finishing
 * (cutShift): kept whole, cut to the hours (at least an hour left), or lost.
 */
export function shiftFate(
  shift: { startsAt: string; endsAt: string; requested?: Hours | null },
  hours: Hours,
): 'whole' | 'cut' | 'lost' {
  const asked = shift.requested ?? shift;
  const askedStart = Date.parse(asked.startsAt);
  const askedEnd = Date.parse(asked.endsAt);
  const start = Math.max(askedStart, Date.parse(hours.startsAt));
  const end = Math.min(askedEnd, Date.parse(hours.endsAt));
  if (end <= start) return 'lost';
  if (start === askedStart && end === askedEnd) return 'whole';
  return end - start >= HOUR_MS ? 'cut' : 'lost';
}
