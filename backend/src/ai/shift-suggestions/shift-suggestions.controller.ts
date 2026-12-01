import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import { aiRunSchema, askMilaSchema, type AskMilaInput } from '../ai.api-schemas.js';
import {
  acceptShiftChangesSchema,
  acceptTeamSuggestionsSchema,
  type AcceptShiftChangesInput,
  type AcceptTeamSuggestionsInput,
} from './shift-suggestions.api-schemas.js';
import { ShiftSuggestionsService } from './shift-suggestions.service.js';

/**
 * "Stel teams en shiften voor" on one event (docs/info.md §7.7.1 A). Changes the event: 'manage'.
 * Rejecting and the event's state and stream are the shared routes under /ai.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/shift-suggestions')
export class ShiftSuggestionsController {
  constructor(private readonly suggestions: ShiftSuggestionsService) {}

  /** Queues a run; the result arrives on the stream. */
  @Post()
  @HttpCode(202)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 202, standardSchema: aiRunSchema })
  request(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: askMilaSchema }) body: AskMilaInput,
  ) {
    return this.suggestions.request(org, access, body.instruction);
  }

  /** New teams, each with the shifts kept. */
  @Post('accept-teams')
  @HttpCode(204)
  @RequireEventAccess('manage')
  acceptTeams(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: acceptTeamSuggestionsSchema }) body: AcceptTeamSuggestionsInput,
  ) {
    return this.suggestions.acceptTeams(org, access, body);
  }

  /** Extra shifts and other capacities on existing teams. */
  @Post('accept-changes')
  @HttpCode(204)
  @RequireEventAccess('manage')
  acceptChanges(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: acceptShiftChangesSchema }) body: AcceptShiftChangesInput,
  ) {
    return this.suggestions.acceptChanges(org, access, body);
  }
}
