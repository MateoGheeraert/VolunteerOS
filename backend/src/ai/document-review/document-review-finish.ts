import type { AiSuggestionRow, EventAudienceRow, EventRow } from '../../db/schema/index.js';
import { documentProposalPayloadSchema, type DocumentProposalPayload } from '../ai.types.js';
import { normalizeText } from '../shared/text.js';

/**
 * The rules of finishing a document review (docs/info.md §7.12): in what order the kept proposals
 * are added, which of them exist by now, and whether the event moved since Mila read. Pure.
 */

/** What others build on goes first: the build-up before its shifts, suppliers before lines. */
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
  event: Pick<EventRow, 'startsAt' | 'endsAt'>,
): boolean =>
  result !== null &&
  (Date.parse(result.eventStartsAt) !== event.startsAt.getTime() ||
    Date.parse(result.eventEndsAt) !== event.endsAt.getTime());

/** What the event and the organization have, as far as a proposal could repeat it. */
export interface Existing {
  taskTitles: string[];
  teamNames: string[];
  budgetLines: { type: 'income' | 'expense'; title: string }[];
  /** The organization's suppliers, archived ones included. */
  suppliers: { id: string; name: string; archived: boolean }[];
}

export type AudienceFields = Pick<
  EventAudienceRow,
  | 'audiences'
  | 'description'
  | 'ageMin'
  | 'ageMax'
  | 'region'
  | 'entryPriceCents'
  | 'pitch'
  | 'promotionBudgetCents'
>;

const same = (a: string, b: string) => normalizeText(a) === normalizeText(b);

/** The organization's supplier of this name, archived or not. */
export const supplierNamed = (existing: Existing, name: string) =>
  existing.suppliers.find((supplier) => same(supplier.name, name));

/**
 * Whether what the proposal adds is there by now: the organizer made it meanwhile, or filled in
 * the field. It is skipped then, never changed.
 */
export function existsAlready(
  payload: DocumentProposalPayload,
  existing: Existing,
  event: Pick<
    EventRow,
    'description' | 'location' | 'expectedAttendance' | 'setupStartsAt' | 'teardownEndsAt'
  >,
  audience: AudienceFields | null,
): boolean {
  switch (payload.type) {
    case 'event_field': {
      const value = event[payload.field];
      return value !== null && value !== '';
    }
    case 'audience':
      return Object.keys(audiencePatch(payload)).some((key) => {
        const value = audience?.[key as keyof AudienceFields];
        return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined;
      });
    case 'supplier':
      return supplierNamed(existing, payload.name) !== undefined;
    case 'task':
      return existing.taskTitles.some((title) => same(title, payload.title));
    case 'team':
      return existing.teamNames.some((name) => same(name, payload.name));
    case 'budget_line':
      return existing.budgetLines.some(
        (line) => line.type === payload.entryType && same(line.title, payload.title),
      );
  }
}

/** The Publiek fields one proposal fills in. */
export function audiencePatch(
  payload: Extract<DocumentProposalPayload, { type: 'audience' }>,
): Partial<AudienceFields> {
  switch (payload.field) {
    case 'ages':
      return { ageMin: payload.value.min, ageMax: payload.value.max };
    case 'audiences':
      return { audiences: payload.value };
    case 'description':
      return { description: payload.value };
    case 'region':
      return { region: payload.value };
    case 'pitch':
      return { pitch: payload.value };
    case 'entryPriceCents':
      return { entryPriceCents: payload.value };
    case 'promotionBudgetCents':
      return { promotionBudgetCents: payload.value };
  }
}

/**
 * Who a task is for: a member who is still one, else the name as typed. Someone who left the
 * organization since the reading is not assigned at all.
 */
export function assigneeOf(
  assignee: Extract<DocumentProposalPayload, { type: 'task' }>['assignee'],
  stillMember: boolean,
): { assigneeUserId: string | null; assigneeName: string | null } {
  if (!assignee) return { assigneeUserId: null, assigneeName: null };
  if (assignee.userId) {
    return { assigneeUserId: stillMember ? assignee.userId : null, assigneeName: null };
  }
  return { assigneeUserId: null, assigneeName: assignee.name };
}
