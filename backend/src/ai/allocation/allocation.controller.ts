import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import { aiRunSchema } from '../ai.api-schemas.js';
import {
  acceptNoteRulesSchema,
  acceptPlacementsResultSchema,
  placementsSchema,
  type AcceptNoteRulesInput,
  type PlacementsInput,
} from './allocation.api-schemas.js';
import { AllocationService } from './allocation.service.js';

/**
 * "Laat Mila verdelen" on one event (docs/info.md §7.7.1 C): the proposal, and the rules she read
 * from the volunteers' notes for it. Changes the event: 'manage'.
 * Rejecting and the event's state and stream are the shared routes under /ai.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/allocation')
export class AllocationController {
  constructor(private readonly allocation: AllocationService) {}

  /** Queues an allocation; the proposal arrives on the stream. */
  @Post()
  @HttpCode(202)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 202, standardSchema: aiRunSchema })
  request(@CurrentOrg() org: OrgContext, @CurrentEventAccess() access: EventAccess) {
    return this.allocation.request(org, access);
  }

  /** Takes over placements of the proposal as proposed assignments. */
  @Post('accept-placements')
  @HttpCode(200)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: acceptPlacementsResultSchema })
  acceptPlacements(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: placementsSchema }) body: PlacementsInput,
  ) {
    return this.allocation.acceptPlacements(org, access, body);
  }

  @Post('discard-placements')
  @HttpCode(204)
  @RequireEventAccess('manage')
  discardPlacements(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: placementsSchema }) body: PlacementsInput,
  ) {
    return this.allocation.discardPlacements(org, access, body);
  }

  /** Rules read from notes, as the organizer set them. */
  @Post('accept-note-rules')
  @HttpCode(204)
  @RequireEventAccess('manage')
  acceptNoteRules(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: acceptNoteRulesSchema }) body: AcceptNoteRulesInput,
  ) {
    return this.allocation.acceptNoteRules(org, access, body);
  }
}
