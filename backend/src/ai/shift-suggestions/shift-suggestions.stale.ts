import type {
  AiSuggestionKind,
  AiSuggestionRow,
  ShiftRow,
  TeamRow,
} from '../../db/schema/index.js';
import { shiftChangePayloadSchema, teamSuggestionPayloadSchema } from '../ai.types.js';
import { normalizeText } from '../shared/text.js';

/** The planning cards: a new team, an extra shift or another capacity. */
export const PLANNING_CARD_KINDS: AiSuggestionKind[] = ['team_suggestion', 'shift_change'];

/**
 * The dedup keys of the cards whose cause went away (docs/info.md §7.7.1 A): a team with that name
 * exists by now, or the team or shift a card changes is gone or already like that. Pure.
 */
export function stalePlanningCards(
  cards: Pick<AiSuggestionRow, 'kind' | 'dedupKey' | 'payload'>[],
  teams: Pick<TeamRow, 'id' | 'name'>[],
  shifts: Pick<ShiftRow, 'id' | 'teamId' | 'startsAt' | 'capacity'>[],
): string[] {
  const teamIds = new Set(teams.map((team) => team.id));
  const teamNames = new Set(teams.map((team) => normalizeText(team.name)));
  const isStale = ({ kind, payload }: (typeof cards)[number]): boolean => {
    if (kind === 'team_suggestion') {
      return teamNames.has(normalizeText(teamSuggestionPayloadSchema.parse(payload).name));
    }
    if (kind !== 'shift_change') return false;
    const change = shiftChangePayloadSchema.parse(payload);
    if (change.type === 'capacity') {
      const shift = shifts.find((s) => s.id === change.shiftId);
      return !shift || shift.capacity === change.capacity;
    }
    const startsAt = new Date(change.startsAt).getTime();
    return (
      !teamIds.has(change.teamId) ||
      shifts.some((s) => s.teamId === change.teamId && s.startsAt.getTime() === startsAt)
    );
  };
  return cards.filter(isStale).map((card) => card.dedupKey);
}
