'use client';

import { useState } from 'react';
import type { AiEventState, Event, Planning, PlanningRule } from '@/api/generated/types.gen';
import { MILA_PROPOSAL_ATTRIBUTE } from '@/components/mila';
import { useMarkSuggestionsSeen } from '@/features/ai/use-mark-suggestions-seen';
import { useAiLive } from '@/features/ai/use-ai-live';
import { useScrollToMilaProposal } from '@/features/ai/use-scroll-to-mila-proposal';
import {
  PlanningBoard,
  type BoardMilaSlots,
  type PlanningOpen,
} from '@/features/planning/planning-board';
import { shiftDay } from '@/features/planning/planning-rules';
import { AllocationBanner, useProposal } from './allocation';
import {
  capacityFor,
  extraShiftsFor,
  SuggestedCapacity,
  SuggestedExtraShift,
  SuggestedTeamLane,
} from './board-suggestions';
import { PlanningMilaBar } from './planning-mila-bar';
import { planningProposals } from './proposals';
import type { ShiftChangeSuggestion, TeamSuggestion } from './schemas';
import { TeamSuggestionDialog } from './team-suggestion-dialog';

/**
 * The planning page with Mila (docs/info.md §7.7.1): her line above the board, her proposal's
 * explanation, and the board with her proposals in it: new teams as dashed lanes, extra shifts
 * as dashed cards, other capacities on the shift, and her draft chips. Only where Mila shows
 * (`getMilaState`); everyone else gets the board alone.
 */
export function PlanningWithMila({
  event,
  planning,
  state,
  rules,
  initialOpen,
}: {
  event: Event;
  planning: Planning;
  state: AiEventState;
  rules: PlanningRule[];
  initialOpen?: PlanningOpen;
}) {
  useAiLive(event.id);
  const { teams, changes, noteRules, allocation, onBoard } = planningProposals(state.suggestions);
  const proposal = useProposal(event.id, allocation);
  const [editing, setEditing] = useState<TeamSuggestion | null>(null);
  // What the organizer typed on her extra shifts, by suggestion.
  const [capacities, setCapacities] = useState<Record<string, string>>({});
  const capacityOf = (change: ShiftChangeSuggestion) =>
    capacities[change.id] ?? String(change.payload.capacity);
  useMarkSuggestionsSeen(event.id, onBoard);

  // "Bekijk voorstellen" from the overview scrolls to the first; when only rules from notes wait,
  // they live in the Regels dialog, so that opens.
  const showProposals = useScrollToMilaProposal();
  const rulesRequested = showProposals && noteRules.length > 0 && onBoard.length === 0;

  const slots: BoardMilaSlots = {
    days: [
      ...teams.flatMap((suggestion) => suggestion.payload.shifts.map((shift) => shift.startsAt)),
      ...changes.map((change) => change.payload.startsAt),
    ].map((startsAt) => shiftDay({ startsAt })),
    lanes: (day) =>
      teams.length > 0
        ? teams.map((suggestion) => (
            <SuggestedTeamLane
              key={suggestion.id}
              eventId={event.id}
              suggestion={suggestion}
              day={day}
              onEdit={() => setEditing(suggestion)}
            />
          ))
        : null,
    extraShifts: (teamId, day) =>
      extraShiftsFor(changes, teamId, day, (suggestion) => (
        <SuggestedExtraShift
          key={suggestion.id}
          eventId={event.id}
          suggestion={suggestion}
          capacity={capacityOf(suggestion)}
          onCapacityChange={(capacity) =>
            setCapacities((current) => ({ ...current, [suggestion.id]: capacity }))
          }
        />
      )),
    onShift: (shiftId) =>
      capacityFor(changes, shiftId, (suggestion) => (
        <SuggestedCapacity key={suggestion.id} eventId={event.id} suggestion={suggestion} />
      )),
  };

  return (
    <>
      <PlanningMilaBar
        event={event}
        planning={planning}
        state={state}
        rules={rules}
        teams={teams}
        changes={changes}
        capacityOf={capacityOf}
        noteRules={noteRules}
        rulesRequested={rulesRequested}
      />
      {allocation && proposal && (
        // Her explanation comes before her chips on the board: "Bekijk voorstellen" stops here.
        <div {...{ [MILA_PROPOSAL_ATTRIBUTE]: '' }}>
          <AllocationBanner
            eventId={event.id}
            suggestion={allocation}
            proposal={proposal}
            planning={planning}
          />
        </div>
      )}
      <PlanningBoard
        event={event}
        planning={planning}
        canManage
        readOnly={false}
        initialOpen={initialOpen}
        proposal={proposal}
        mila={slots}
      />
      <TeamSuggestionDialog
        eventId={event.id}
        suggestion={editing}
        onClose={() => setEditing(null)}
      />
    </>
  );
}
