import type { AcceptNoteRules, AiSuggestion } from '@/api/generated/types.gen';
import {
  draftToRuleBody,
  type AllocationSuggestion,
  type RuleSuggestion,
  type ShiftChangeSuggestion,
  type TeamSuggestion,
} from './schemas';

/**
 * Mila's open proposals on the planning page, by where they show: new teams and shift changes in
 * the schedule, her allocation above it (`onBoard` together), and rules read in notes in the Regels
 * dialog, which count as seen only once that dialog is open.
 */
export function planningProposals(suggestions: AiSuggestion[]) {
  const teams = suggestions.filter((s): s is TeamSuggestion => s.kind === 'team_suggestion');
  const changes = suggestions.filter((s): s is ShiftChangeSuggestion => s.kind === 'shift_change');
  const noteRules = suggestions.filter((s): s is RuleSuggestion => s.kind === 'planning_rule');
  const allocation =
    suggestions.find((s): s is AllocationSuggestion => s.kind === 'allocation') ?? null;
  const onBoard: AiSuggestion[] = [...teams, ...changes, ...(allocation ? [allocation] : [])];
  return { teams, changes, noteRules, allocation, onBoard };
}

/** What her line on the planning page says: her work, else her proposals, else what she offers. */
export function planningBarMessage({
  suggesting,
  allocating,
  count,
  hasTeams,
}: {
  suggesting: boolean;
  allocating: boolean;
  count: number;
  hasTeams: boolean;
}) {
  if (suggesting) return 'suggesting';
  if (allocating) return 'allocating';
  if (count > 0) return 'suggestions';
  return hasTeams ? 'idle' : 'empty';
}

/** What the organizer set on a rule read in a note: who is meant, and for how long it holds. */
export interface NoteRuleChoice {
  otherId: string | null;
  scope: RuleSuggestion['payload']['scope'];
}
export const noteRuleChoice = ({ payload }: RuleSuggestion): NoteRuleChoice => ({
  otherId: payload.other?.volunteerId ?? null,
  scope: payload.scope,
});

/** The rule as set, to accept; null while it isn't clear who is meant. */
export function noteRuleItem(
  suggestion: RuleSuggestion,
  choice: NoteRuleChoice = noteRuleChoice(suggestion),
): AcceptNoteRules['items'][number] | null {
  const rule = draftToRuleBody({
    ...suggestion.payload,
    ...choice,
    personId: suggestion.payload.person.volunteerId,
  });
  return rule && { suggestionId: suggestion.id, rule };
}
