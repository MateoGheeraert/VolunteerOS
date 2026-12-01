import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import {
  createDraftTasksSchema,
  draftTasksSchema,
  taskDraftSchema,
  type CreateDraftTasksInput,
  type DraftTasksInput,
} from './task-drafts.api-schemas.js';
import { TaskDraftsService } from './task-drafts.service.js';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

/**
 * "Help me taken maken" on one event: the organizer's own list as tasks, while they wait. Changes
 * the event: 'manage'.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/task-drafts')
export class TaskDraftsController {
  constructor(private readonly drafts: TaskDraftsService) {}

  /** Tasks to check; nothing is created yet. */
  @Post()
  @HttpCode(200)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: taskDraftSchema })
  draft(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: draftTasksSchema }) body: DraftTasksInput,
  ) {
    return this.drafts.draft(org, access, body.text);
  }

  /** Creates the drafted tasks the organizer kept, as they edited them. */
  @Post(':runId/tasks')
  @HttpCode(204)
  @RequireEventAccess('manage')
  create(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Param('runId', uuid) runId: string,
    @Body({ schema: createDraftTasksSchema }) body: CreateDraftTasksInput,
  ) {
    return this.drafts.create(org, access, runId, body);
  }
}
