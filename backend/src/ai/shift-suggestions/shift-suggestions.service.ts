import { BadRequestException, Injectable } from '@nestjs/common';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { PlanningService } from '../../features/planning/planning.service.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { shiftChangePayloadSchema } from '../ai.types.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import type {
  AcceptShiftChangesInput,
  AcceptTeamSuggestionsInput,
} from './shift-suggestions.api-schemas.js';

/** "Stel teams en shiften voor", and taking over the cards (docs/info.md §7.7.1 A). */
@Injectable()
export class ShiftSuggestionsService {
  constructor(
    private readonly runs: AiRunsService,
    private readonly suggestions: AiSuggestionsService,
    private readonly planning: PlanningService,
  ) {}

  request(
    org: OrgContext,
    access: EventAccess,
    /** What the organizer asks for ("twee shiften afwas"); without it Mila decides herself. */
    instruction?: string,
  ): Promise<AiRunDto> {
    return this.runs.request(org, access, 'shift_suggestions', instruction);
  }

  /** Creates each team (as edited) with the shifts kept. */
  acceptTeams(
    org: OrgContext,
    access: EventAccess,
    input: AcceptTeamSuggestionsInput,
  ): Promise<void> {
    return this.suggestions.accept(
      org,
      access,
      'team_suggestion',
      input.items,
      async (tx, item, { scope }) => {
        const team = await this.planning.createTeamInTransaction(
          tx,
          scope,
          access.event,
          item.team,
        );
        for (const shift of item.shifts) {
          const startsAt = new Date(shift.startsAt);
          const endsAt = new Date(shift.endsAt);
          if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
          await this.planning.createShiftInTransaction(tx, scope, access.event, {
            teamId: team.id,
            meetingPoint: null,
            startsAt,
            endsAt,
            capacity: shift.capacity,
          });
        }
      },
    );
  }

  /** Adds each extra shift, or sets the new capacity (as edited). */
  acceptChanges(
    org: OrgContext,
    access: EventAccess,
    input: AcceptShiftChangesInput,
  ): Promise<void> {
    return this.suggestions.accept(
      org,
      access,
      'shift_change',
      input.items,
      async (tx, item, { row, scope }) => {
        const payload = shiftChangePayloadSchema.parse(row.payload);
        const capacity = item.capacity ?? payload.capacity;
        if (payload.type === 'capacity') {
          await this.planning.setCapacityInTransaction(
            tx,
            scope,
            access.event,
            payload.shiftId!,
            capacity,
          );
        } else {
          await this.planning.createShiftInTransaction(tx, scope, access.event, {
            teamId: payload.teamId,
            // The one the organizer named, else the team's (null).
            meetingPoint: payload.meetingPoint ?? null,
            startsAt: new Date(payload.startsAt),
            endsAt: new Date(payload.endsAt),
            capacity,
          });
        }
      },
    );
  }
}
