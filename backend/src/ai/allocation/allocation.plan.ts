import type { AiSuggestionRow } from '../../db/schema/index.js';
import { allocate, type SolverInput, type SolverRule } from '../../features/planning/allocation.js';
import { planningRulePayloadSchema, type AllocationPayload } from '../ai.types.js';
import { toSolverRule } from '../rule-drafts/rule-drafts.plan.js';

/** The pure parts of "Laat Mila verdelen" (docs/info.md §7.7.1 C). */

interface PlacementRef {
  applicationId: string;
  shiftId: string;
}

/**
 * Placements one proposal may hold: they can always be taken over in one request. For an even
 * bigger board the next proposal has the rest.
 */
export const MAX_PLACEMENTS = 2000;

export interface AllocationPlan {
  title: string;
  /** Mila's summary in her voice; the board lists each gap with its reason. */
  explanation: string;
  payload: AllocationPayload;
}

/** Fills the board's open places, with the rules from the notes on top of the confirmed ones. */
export function planAllocation(
  board: SolverInput,
  noteRules: SolverRule[],
  /** Some volunteers wrote notes, and Mila couldn't read them. */
  notesUnread: boolean,
): AllocationPlan {
  const rules = [...board.rules, ...noteRules];
  const result = allocate({ ...board, rules });
  const placements = result.placements.slice(0, MAX_PLACEMENTS);
  const payload: AllocationPayload = {
    placements,
    gaps: result.gaps,
    unplaced: result.unplaced,
    proposed: placements.length,
    accepted: 0,
    rulesApplied: rules.length,
    rulesFromNotes: noteRules.length,
  };
  return {
    title: `Voorstel: ${payload.proposed} ${payload.proposed === 1 ? 'plaats' : 'plaatsen'}`,
    explanation: explain(payload, openPlaces(board), notesUnread),
    payload,
  };
}

/**
 * The rules of note cards still waiting for the organizer: they apply until decided. Cards of the
 * current run (`newKeys`) are left out, like those whose people aren't clear yet.
 */
export function waitingNoteRules(
  cards: Pick<AiSuggestionRow, 'status' | 'dedupKey' | 'payload'>[],
  newKeys: ReadonlySet<string>,
): SolverRule[] {
  return cards.flatMap((card) => {
    if (card.status !== 'pending' || newKeys.has(card.dedupKey)) return [];
    const parsed = planningRulePayloadSchema.safeParse(card.payload);
    if (!parsed.success) return [];
    const { person, other } = parsed.data;
    if (!person.volunteerId || (other && !other.volunteerId)) return [];
    return [toSolverRule(parsed.data, person.volunteerId)];
  });
}

const placementKey = (p: PlacementRef) => `${p.applicationId}:${p.shiftId}`;

/** The asked placements that are still in the proposal, each once. */
export function pickPlacements(payload: AllocationPayload, asked: PlacementRef[]): PlacementRef[] {
  const open = new Set(payload.placements.map(placementKey));
  return asked.filter((p) => open.delete(placementKey(p)));
}

/** The proposal's placements without the chosen ones. */
export function withoutPlacements(payload: AllocationPayload, chosen: PlacementRef[]) {
  const gone = new Set(chosen.map(placementKey));
  return payload.placements.filter((p) => !gone.has(placementKey(p)));
}

const openPlaces = ({ shifts, assignments }: SolverInput): number =>
  shifts.reduce(
    (sum, shift) =>
      sum + Math.max(0, shift.capacity - assignments.filter((a) => a.shiftId === shift.id).length),
    0,
  );

function explain(payload: AllocationPayload, openBefore: number, notesUnread: boolean): string {
  if (openBefore === 0) return 'Alle plaatsen zijn al ingevuld: ik heb niets meer te verdelen.';
  const open = payload.gaps.reduce((sum, gap) => sum + gap.missing, 0);
  const parts = [
    payload.proposed === 0
      ? `Ik vond niemand meer voor de ${openBefore} open plaatsen.`
      : `Ik stel ${payload.proposed} van de ${openBefore} open plaatsen voor.`,
  ];
  if (payload.proposed > 0 && open > 0) {
    parts.push(`${open} ${open === 1 ? 'plaats blijft' : 'plaatsen blijven'} open.`);
  }
  if (notesUnread) {
    parts.push('Ik kon de notities van de vrijwilligers niet lezen: kijk ze zelf even na.');
  }
  if (payload.rulesFromNotes > 0) {
    parts.push(
      `Ik hield rekening met ${payload.rulesFromNotes} ${payload.rulesFromNotes === 1 ? 'ding' : 'dingen'} uit de notities.`,
    );
  }
  return parts.join(' ');
}
