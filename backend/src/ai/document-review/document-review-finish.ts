import type { AiSuggestionRow } from '../../db/schema/index.js';
import { documentProposalPayloadSchema, type DocumentProposalPayload } from '../ai.types.js';

/**
 * The order proposals are added in when a review is finished: what others build on first. The
 * build-up times before the shifts that fall in them, suppliers before the lines that pay them.
 * Pure.
 */
const ORDER: Record<DocumentProposalPayload['type'], number> = {
  event_field: 0,
  audience: 1,
  supplier: 2,
  task: 3,
  team: 4,
  budget_line: 5,
};

export interface AcceptedProposal {
  row: AiSuggestionRow;
  payload: DocumentProposalPayload;
}

export function inAddingOrder(rows: readonly AiSuggestionRow[]): AcceptedProposal[] {
  return rows
    .map((row) => ({ row, payload: documentProposalPayloadSchema.parse(row.payload) }))
    .toSorted(
      (a, b) =>
        ORDER[a.payload.type] - ORDER[b.payload.type] ||
        a.row.createdAt.getTime() - b.row.createdAt.getTime(),
    );
}

/** The event's dates no longer match what the documents were read for. */
export const datesChanged = (
  result: { eventStartsAt: string; eventEndsAt: string } | null,
  event: { startsAt: Date; endsAt: Date },
): boolean =>
  result !== null &&
  (Date.parse(result.eventStartsAt) !== event.startsAt.getTime() ||
    Date.parse(result.eventEndsAt) !== event.endsAt.getTime());
