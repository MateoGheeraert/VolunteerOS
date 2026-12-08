import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import {
  askMilaChatSchema,
  milaChatEventSchema,
  milaConversationDetailSchema,
  milaConversationSchema,
  type AskMilaChatInput,
  type MilaChatEvent,
} from './chat.api-schemas.js';
import { MilaChatService } from './mila-chat.service.js';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

/**
 * Mila's chat on one event (docs/info.md §7.13): the organizer's own conversations, and asking
 * her a question. Like all of Mila: 'manage', and a 409 on archived events.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/chat')
export class MilaChatController {
  constructor(private readonly chat: MilaChatService) {}

  /** The caller's own conversations on the event, latest first. */
  @Get('conversations')
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: z.array(milaConversationSchema) })
  list(@CurrentOrg() org: OrgContext, @CurrentEventAccess() access: EventAccess) {
    return this.chat.list(org, access);
  }

  /** One of the caller's conversations with its messages; 404 for anyone else's. */
  @Get('conversations/:conversationId')
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: milaConversationDetailSchema })
  get(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Param('conversationId', uuid) conversationId: string,
  ) {
    return this.chat.get(org, access, conversationId);
  }

  @Delete('conversations/:conversationId')
  @HttpCode(204)
  @RequireEventAccess('manage')
  delete(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Param('conversationId', uuid) conversationId: string,
  ) {
    return this.chat.delete(org, access, conversationId);
  }

  /**
   * Asks Mila a question. Her answer streams as newline-delimited JSON (`MilaChatEvent` per
   * line). 409 before anything streams on an archived event or when she is off.
   */
  @Post()
  @RequireEventAccess('manage')
  @ApiProduces('application/x-ndjson')
  @ApiResponse({ status: 200, standardSchema: milaChatEventSchema })
  async ask(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: askMilaChatSchema }) body: AskMilaChatInput,
    @Res() res: Response,
  ): Promise<void> {
    const stopped = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) stopped.abort();
    });
    const send = (event: MilaChatEvent) => {
      if (!res.headersSent) {
        res.status(200);
        res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('cache-control', 'no-cache, no-transform');
        res.setHeader('x-accel-buffering', 'no');
      }
      if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
    };
    // Errors before the first line (404, 409) go through Nest's filters as usual.
    await this.chat.ask(org, access, body, send, stopped.signal);
    res.end();
  }
}
