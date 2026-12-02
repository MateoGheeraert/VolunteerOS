import type { DocumentProposal, DocumentReview } from '@/api/generated/types.gen';

/** The review's sections, in the order of the page (docs/info.md §7.12). */
export const SECTIONS = ['event', 'tasks', 'promotion', 'planning', 'budget', 'suppliers'] as const;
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
    ({ payload }) =>
      payload.type === 'supplier' &&
      payload.name.trim().toLowerCase() === supplier.name.trim().toLowerCase(),
  );
  return { name: supplier.name, state: proposed && !off.has(proposed.id) ? 'new' : 'off' };
}
