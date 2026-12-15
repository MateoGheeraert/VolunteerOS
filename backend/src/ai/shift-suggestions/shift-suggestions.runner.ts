import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../db/database.js';
import { shiftWindow } from '../../features/planning/planning-rules.js';
import { PlanningRepository } from '../../features/planning/planning.repository.js';
import { PlanningService } from '../../features/planning/planning.service.js';
import type { Ask, FeatureRunner, RunContext } from '../runs/feature-runner.js';
import { OUTPUT_LANGUAGE } from '../runs/run-context.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import {
  buildShiftSuggestionContext,
  type ShiftSuggestionContext,
} from './shift-suggestions.context.js';
import {
  shiftSuggestionOutputSchema,
  type ShiftSuggestionOutput,
} from './shift-suggestions.output-schema.js';
import { planShiftSuggestions } from './shift-suggestions.plan.js';
import { shiftSuggestionsPrompt } from './shift-suggestions.prompt.js';
import { PLANNING_CARD_KINDS } from './shift-suggestions.stale.js';

/**
 * "Stel teams en shiften voor" (docs/info.md §7.7.1 A): the event, its previous edition's teams
 * and shifts and the staffing catalogue become team and shift cards. A new request replaces the
 * cards still open (accepted and rejected ones stay), so the board shows one plan, and a team
 * asked for again gets its new shifts.
 */
@Injectable()
export class ShiftSuggestionsRunner implements FeatureRunner<
  ShiftSuggestionContext,
  ShiftSuggestionOutput
> {
  constructor(
    private readonly planning: PlanningRepository,
    private readonly board: PlanningService,
    private readonly suggestions: AiSuggestionsRepository,
  ) {}

  async load({ run, event, previousEdition, today }: RunContext): Promise<ShiftSuggestionContext> {
    const [teams, previousTeams, applications, earlier] = await Promise.all([
      this.teamsWithShifts(event.id),
      previousEdition ? this.teamsWithShifts(previousEdition.id) : Promise.resolve([]),
      this.planning.listApplications(event.id),
      this.suggestions.listForEvent(event.id, PLANNING_CARD_KINDS),
    ]);
    const window = shiftWindow(event);
    return buildShiftSuggestionContext({
      language: OUTPUT_LANGUAGE,
      today,
      event: {
        id: event.id,
        name: event.name,
        eventType: event.eventType,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        windowStartsAt: window.startsAt,
        windowEndsAt: window.endsAt,
        expectedAttendance: event.expectedAttendance,
        volunteerCount: applications.length,
        shiftsPerVolunteer:
          event.volunteerCommitment === 'whole_event' ? null : event.shiftsPerVolunteer,
      },
      previousEdition: previousEdition
        ? {
            id: previousEdition.id,
            name: previousEdition.name,
            startsAt: previousEdition.startsAt,
            expectedAttendance: previousEdition.expectedAttendance,
            actualAttendance: previousEdition.actualAttendance,
            retrospective: previousEdition.retrospective,
            teams: previousTeams,
          }
        : null,
      currentTeams: teams,
      // Open proposals are replaced by this run, so only decided ones are "suggested before".
      earlierSuggestions: earlier
        .filter((row) => row.status === 'accepted' || row.status === 'rejected')
        .map((row) => ({ title: row.title, status: row.status })),
      instruction: run.instruction,
    });
  }

  generate(
    ask: Ask,
    { prompt }: ShiftSuggestionContext,
    { run }: RunContext,
  ): Promise<ShiftSuggestionOutput> {
    return ask({
      ...shiftSuggestionsPrompt(Boolean(run.instruction)),
      schema: shiftSuggestionOutputSchema,
      prompt,
    });
  }

  async persist(
    tx: Transaction,
    { run, event, owner }: RunContext,
    { refs, teamRefs, shiftRefs }: ShiftSuggestionContext,
    output: ShiftSuggestionOutput,
  ) {
    const teams = await this.planning.listTeams(event.id, tx);
    const plan = planShiftSuggestions(output, refs, {
      window: shiftWindow(event),
      existingTeamNames: teams.map((team) => team.name),
      teamRefs,
      shiftRefs,
    });
    // Asked from the chat for only this: the board's other open cards stay as they are.
    if (!run.onlyRequest) {
      await this.suggestions.dismissPending(tx, event.id, PLANNING_CARD_KINDS);
    }
    await this.suggestions.upsert(
      tx,
      plan.cards.map((card) => ({ ...card, ...owner })),
      // Asked for in so many words ("twee shiften afwas"): back, even if rejected before.
      { reopenRejected: Boolean(run.instruction), refreshPending: Boolean(run.instruction) },
    );
    // The teams and shifts the model saw may have changed during its call.
    await this.board.closeStaleCards(tx, event.id);
    return plan.dropped;
  }

  /** The event's teams, each with its shifts and how many people are on them. */
  private async teamsWithShifts(eventId: string) {
    const [teams, shifts, assignments] = await Promise.all([
      this.planning.listTeams(eventId),
      this.planning.listShifts(eventId),
      this.planning.listAssignments(eventId),
    ]);
    return teams.map((team) => ({
      id: team.id,
      name: team.name,
      description: team.description,
      defaultMeetingPoint: team.defaultMeetingPoint,
      shifts: shifts
        .filter((s) => s.teamId === team.id)
        .map((s) => ({
          id: s.id,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          capacity: s.capacity,
          assigned: assignments.filter((a) => a.shiftId === s.id).length,
        })),
    }));
  }
}
