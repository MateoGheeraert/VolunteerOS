import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import { aiRunSchema, askMilaSchema, type AskMilaInput } from '../ai.api-schemas.js';
import {
  acceptTaskSuggestionsSchema,
  type AcceptTaskSuggestionsInput,
} from './task-suggestions.api-schemas.js';
import { TaskSuggestionsService } from './task-suggestions.service.js';

/**
 * Mila's task suggestions on one event. They change the event, so everything here needs 'manage'.
 * Rejecting and the event's state and stream are the shared routes under /ai.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/task-suggestions')
export class TaskSuggestionsController {
  constructor(private readonly suggestions: TaskSuggestionsService) {}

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

  @Post('accept')
  @HttpCode(204)
  @RequireEventAccess('manage')
  accept(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: acceptTaskSuggestionsSchema }) body: AcceptTaskSuggestionsInput,
  ) {
    return this.suggestions.accept(org, access, body);
  }
}
