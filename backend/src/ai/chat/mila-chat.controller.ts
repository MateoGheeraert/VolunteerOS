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
import { createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import {
  askMilaChatSchema,
  milaChatDataSchema,
  milaConversationDetailSchema,
  milaConversationSchema,
  type AskMilaChatInput,
  type MilaUIMessage,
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
   * Asks Mila a question. Her answer streams as an AI SDK UI message stream (Server-Sent Events,
   * for `useChat`), with the data parts in `MilaChatData`. 404 and 409 come before anything
   * streams.
   */
  @Post()
  @RequireEventAccess('manage')
  @ApiProduces('text/event-stream')
  @ApiResponse({ status: 200, standardSchema: milaChatDataSchema })
  async ask(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: askMilaChatSchema }) body: AskMilaChatInput,
    @Res() res: Response,
  ): Promise<void> {
    // Listening before the turn is stored: an organizer who leaves meanwhile stops her too.
    const stopped = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) stopped.abort();
    });
    // Errors here (404, 409) go through Nest's filters as usual.
    const turn = await this.chat.start(org, access, body);
    await pipeUIMessageStreamToResponse({
      response: res,
      headers: { 'x-accel-buffering': 'no' },
      stream: createUIMessageStream<MilaUIMessage>({
        execute: ({ writer }) => this.chat.respond(org, access, turn, writer, stopped.signal),
      }),
    });
  }
}
