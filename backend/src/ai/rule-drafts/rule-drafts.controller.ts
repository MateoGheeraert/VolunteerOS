import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import {
  createRulesFromDraftSchema,
  draftRulesSchema,
  ruleDraftResultSchema,
  type CreateRulesFromDraftInput,
  type DraftRulesInput,
} from './rule-drafts.api-schemas.js';
import { RuleDraftsService } from './rule-drafts.service.js';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

/**
 * "Vertel Mila iets over de planning" on one event (docs/info.md §7.7.1 B): the organizer's words
 * as planning rules, while they wait. Changes the event: 'manage'.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/rule-drafts')
export class RuleDraftsController {
  constructor(private readonly drafts: RuleDraftsService) {}

  /** Rule chips to check; nothing is saved yet. */
  @Post()
  @HttpCode(200)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: ruleDraftResultSchema })
  draft(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: draftRulesSchema }) body: DraftRulesInput,
  ) {
    return this.drafts.draft(org, access, body.text);
  }

  /** Saves the rule chips the organizer kept. */
  @Post(':runId/rules')
  @HttpCode(204)
  @RequireEventAccess('manage')
  create(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Param('runId', uuid) runId: string,
    @Body({ schema: createRulesFromDraftSchema }) body: CreateRulesFromDraftInput,
  ) {
    return this.drafts.create(org, access, runId, body);
  }
}
