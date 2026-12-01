import { z } from 'zod';
import type {
  AcceptShiftChanges,
  AcceptTeamSuggestions,
  AiSuggestion,
  AllocationPlacements,
  CreatePlanningRule,
  PlanningRule,
  RuleDraft,
} from '@/api/generated/types.gen';
import { zAcceptShiftChanges, zCreatePlanningRule, zDraftRules } from '@/api/generated/zod.gen';

/**
 * Shapes for Mila on the planning page (docs/info.md §7.7.1), shared by the components and the
 * server actions. The backend validates everything again.
 */

export type TeamSuggestion = Extract<AiSuggestion, { kind: 'team_suggestion' }>;
export type ShiftChangeSuggestion = Extract<AiSuggestion, { kind: 'shift_change' }>;
export type RuleSuggestion = Extract<AiSuggestion, { kind: 'planning_rule' }>;
export type AllocationSuggestion = Extract<AiSuggestion, { kind: 'allocation' }>;
export type RuleKind = PlanningRule['kind'];
export type RuleScope = PlanningRule['scope'];

/** Every kind the API knows, musts first, then wishes. */
export const RULE_KINDS: readonly RuleKind[] = zCreatePlanningRule.shape.kind.options;
export const TEAM_RULES: RuleKind[] = ['not_team', 'only_team', 'prefers_team'];
export const PAIR_RULES: RuleKind[] = ['never_together', 'prefer_together'];
export const TIME_RULES: RuleKind[] = ['not_before', 'not_after'];
/** Soft rules weigh; the others the allocation never breaks. */
export const SOFT_RULES: RuleKind[] = ['prefers_team', 'prefer_together'];

/**
 * A rule as the API takes it: only the field its kind uses, or null when it is incomplete (no
 * person picked yet, no team, an invalid time).
 */
export function toRuleBody(rule: {
  kind: RuleKind;
  scope: RuleScope;
  volunteerId: string | null;
  otherVolunteerId?: string | null;
  teamName?: string | null;
  maxShifts?: number | null;
  time?: string | null;
}): CreatePlanningRule | null {
  if (!rule.volunteerId) return null;
  const body: CreatePlanningRule = {
    kind: rule.kind,
    scope: rule.scope,
    volunteerId: rule.volunteerId,
  };
  if (TEAM_RULES.includes(rule.kind)) {
    const team = rule.teamName?.trim();
    if (!team) return null;
    body.teamName = team;
  } else if (PAIR_RULES.includes(rule.kind)) {
    if (!rule.otherVolunteerId || rule.otherVolunteerId === rule.volunteerId) return null;
    body.otherVolunteerId = rule.otherVolunteerId;
  } else if (rule.kind === 'max_shifts') {
    if (rule.maxShifts === null || rule.maxShifts === undefined || rule.maxShifts < 0) return null;
    body.maxShifts = rule.maxShifts;
  } else {
    if (!rule.time || !zCreatePlanningRule.shape.time.safeParse(rule.time).success) return null;
    body.time = rule.time;
  }
  return body;
}

/** A chip or card as the organizer set it (person picked, scope chosen) as an API rule. */
export const draftToRuleBody = (
  draft: Pick<RuleDraft, 'kind' | 'scope' | 'teamName' | 'maxShifts' | 'time'> & {
    personId: string | null;
    otherId: string | null;
  },
) =>
  toRuleBody({
    kind: draft.kind,
    scope: draft.scope,
    volunteerId: draft.personId,
    otherVolunteerId: draft.otherId,
    teamName: draft.teamName,
    maxShifts: draft.maxShifts,
    time: draft.time,
  });

/** The longest text about the volunteers, and the bounds of what the organizer can set. */
export const RULE_TEXT_MAX = zDraftRules.shape.text.maxLength!;
export const ruleTextSchema = z.object({ text: z.string().trim().min(1).max(RULE_TEXT_MAX) });
export const MAX_SHIFTS_LIMIT = zCreatePlanningRule.shape.maxShifts.unwrap().unwrap().maxValue!;
const capacitySchema = zAcceptShiftChanges.shape.items.element.shape.capacity.unwrap();
export const CAPACITY_MAX = capacitySchema.maxValue!;
export const isCapacity = (value: number) => capacitySchema.safeParse(value).success;

/** A team to create, as the API takes it: empty texts are none. */
export const teamItem = (
  suggestionId: string,
  team: { name: string; description: string; defaultMeetingPoint: string },
  shifts: AcceptTeamSuggestions['items'][number]['shifts'],
): AcceptTeamSuggestions['items'][number] => ({
  suggestionId,
  team: {
    name: team.name.trim(),
    description: team.description.trim() || null,
    defaultMeetingPoint: team.defaultMeetingPoint.trim() || null,
  },
  shifts,
});

/** A team card taken over as Mila suggested it. */
export const teamAsIs = ({ id, payload }: TeamSuggestion) =>
  teamItem(
    id,
    {
      name: payload.name,
      description: payload.description ?? '',
      defaultMeetingPoint: payload.defaultMeetingPoint ?? '',
    },
    payload.shifts.map(({ startsAt, endsAt, capacity }) => ({ startsAt, endsAt, capacity })),
  );

/** An extra shift or another capacity taken over as Mila suggested it. */
export const shiftChangeItem = (
  { id, payload }: ShiftChangeSuggestion,
  capacity: number = payload.capacity,
): AcceptShiftChanges['items'][number] => ({ suggestionId: id, capacity });

export type PlacementRef = AllocationPlacements['placements'][number];
