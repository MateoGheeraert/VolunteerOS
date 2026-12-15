import { Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import { MilaChangesService } from './mila-changes.service.js';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

/** `applied`: the change was made. `outdated`: the item had moved on, so it was closed instead. */
export const acceptChangeResultSchema = z
  .object({ outcome: z.enum(['applied', 'outdated']) })
  .meta({ id: 'AcceptChangeResult' });

/**
 * Accepting one of Mila's changes from the chat (docs/info.md §7.13 "Changing items"). Rejecting
 * goes through the shared `suggestions/:id/reject`. Changing the event needs 'manage', like the
 * chat itself.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/changes')
export class MilaChangesController {
  constructor(private readonly changes: MilaChangesService) {}

  @Post(':suggestionId/accept')
  @HttpCode(200)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: acceptChangeResultSchema })
  async accept(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Param('suggestionId', uuid) suggestionId: string,
  ) {
    return { outcome: await this.changes.accept(org, access, suggestionId) };
  }
}
