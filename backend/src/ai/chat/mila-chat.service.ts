import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { recordActivity } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { todayInBrussels } from '../../common/brussels-time.js';
import type { Database } from '../../db/database.js';
import type {
  MilaConversationRow,
  MilaMessageRow,
  MilaTurnFailure,
} from '../../db/schema/index.js';
import { assertWritable } from '../../features/events/event-status.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { describeError } from '../generate-structured.js';
import { featureModels } from '../model-catalog.js';
import { proposalBlockLine } from './chat-proposals.js';
import { RefRegistry, resolveMarkers } from './chat-refs.js';
import {
  CHAT_LIMITS,
  conversationTitle,
  editionChain,
  historyForModel,
  mayFallBack,
  turnAllowed,
  turnFailure,
} from './chat-rules.js';
import { formatEditions } from './chat-tool-format.js';
import {
  toMilaConversationDto,
  toMilaMessageDto,
  type AskMilaChatInput,
  type MilaChatWriter,
  type MilaConversationDetailDto,
  type MilaConversationDto,
} from './chat.api-schemas.js';
import { MilaChatAgent } from './mila-chat.agent.js';
import { milaChatSystem } from './mila-chat.prompt.js';
import {
  MilaChatRepository,
  type ConversationOwner,
  type ProposalBlockRow,
} from './mila-chat.repository.js';
import { MilaChatTools } from './mila-chat.tools.js';

const HOUR_MS = 60 * 60 * 1000;

/** The id of her saved answer's part in the UI message. */
const ANSWER_PART = 'answer';

/** A question stored and waiting for Mila's answer. */
export interface ChatTurn {
  conversation: MilaConversationRow;
  answer: MilaMessageRow;
  /** False over the hourly limit: the answer is already stored as failed. */
  allowed: boolean;
}

/**
 * Mila's chat (docs/info.md §7.13). A turn is a stored question and answer, not a run: it
 * streams while the organizer waits. Her model calls (MilaChatAgent) are booked in `ai_usage`
 * under `mila_chat`. She reads, and acts only by starting a feature's run: its proposals show
 * under her answer as a proposal block (§7.13 "Acting: proposals"). Like all of Mila, every
 * request on an archived event is refused with a 409.
 */
@Injectable()
export class MilaChatService {
  private readonly logger = new Logger(MilaChatService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly availability: AiAvailability,
    private readonly agent: MilaChatAgent,
    private readonly chat: MilaChatRepository,
    private readonly tools: MilaChatTools,
  ) {}

  async list(org: OrgContext, access: EventAccess): Promise<MilaConversationDto[]> {
    assertWritable(access.event);
    const rows = await this.chat.listConversations(ownerOf(org, access));
    return rows.map(toMilaConversationDto);
  }

  async get(
    org: OrgContext,
    access: EventAccess,
    conversationId: string,
  ): Promise<MilaConversationDetailDto> {
    assertWritable(access.event);
    const conversation = await this.findOwn(org, access, conversationId);
    const messages = await this.chat.listMessages(conversation);
    const blocks = await this.blocksOf(org, messages);
    return {
      ...toMilaConversationDto(conversation),
      messages: messages.map((message) => toMilaMessageDto(message, blocks)),
    };
  }

  /** A soft delete: hidden and no longer read by Mila, but kept (§7.13). */
  async delete(org: OrgContext, access: EventAccess, conversationId: string): Promise<void> {
    assertWritable(access.event);
    const conversation = await this.findOwn(org, access, conversationId);
    await this.db.transaction(async (tx) => {
      await this.chat.deleteConversation(tx, conversation);
      await recordActivity(tx, org, {
        action: 'deleted',
        entityType: 'mila_conversation',
        entity: conversation,
        eventId: conversation.eventId,
      });
    });
  }

  /**
   * Stores a question and the answer Mila will write, before anything streams. Refuses with a 409
   * when the event is archived or Mila is off, and a 404 when the conversation isn't the
   * organizer's. Over the hourly limit the answer is stored as failed straight away.
   */
  async start(org: OrgContext, access: EventAccess, input: AskMilaChatInput): Promise<ChatTurn> {
    assertWritable(access.event);
    if (!this.availability.enabled) {
      throw new ConflictException('unavailable: Mila is not available');
    }
    const owner = ownerOf(org, access);
    const existing = input.conversationId
      ? await this.findOwn(org, access, input.conversationId)
      : undefined;

    return this.db.transaction(async (tx) => {
      const allowed = turnAllowed(
        await this.chat.countTurnsSince(tx, org.organizationId, new Date(Date.now() - HOUR_MS)),
      );
      const conversation =
        existing ??
        (await this.chat.createConversation(tx, owner, conversationTitle(input.question)));
      if (!existing) {
        await recordActivity(tx, org, {
          action: 'created',
          entityType: 'mila_conversation',
          entity: conversation,
          eventId: conversation.eventId,
        });
      }
      const base = { conversationId: conversation.id, organizationId: org.organizationId };
      await this.chat.insertMessage(tx, {
        ...base,
        role: 'user',
        content: input.question,
        status: 'done',
      });
      const answer = await this.chat.insertMessage(tx, {
        ...base,
        role: 'assistant',
        ...(allowed
          ? { status: 'answering' }
          : { status: 'failed', failureReason: 'rate_limited' }),
      });
      await this.chat.touchConversation(tx, conversation);
      return { conversation, answer, allowed };
    });
  }

  /**
   * Streams Mila's answer to a started turn as an AI SDK UI message: the conversation first, what
   * she reads and her text as they come, and last her saved answer with its sources (`answer`).
   * Every problem ends as a failed answer that says why.
   */
  async respond(
    org: OrgContext,
    access: EventAccess,
    { conversation, answer, allowed }: ChatTurn,
    writer: MilaChatWriter,
    signal?: AbortSignal,
  ): Promise<void> {
    writer.write({ type: 'start', messageId: answer.id });
    writer.write({
      type: 'data-conversation',
      data: toMilaConversationDto(conversation),
      transient: true,
    });
    const finished = allowed
      ? await this.answer(org, access, conversation, answer, writer, signal)
      : answer;
    const blocks = await this.blocksOf(org, [finished]);
    writer.write({
      type: 'data-answer',
      id: ANSWER_PART,
      data: toMilaMessageDto(finished, blocks),
    });
    writer.write({ type: 'finish' });
  }

  /** Lets Mila answer, on each of the providers in turn, and saves what she said. */
  private async answer(
    org: OrgContext,
    access: EventAccess,
    conversation: MilaConversationRow,
    answer: MilaMessageRow,
    writer: MilaChatWriter,
    signal: AbortSignal | undefined,
  ): Promise<MilaMessageRow> {
    const fail = (failureReason: MilaTurnFailure) =>
      this.chat.finishMessage(answer, {
        status: 'failed',
        content: '',
        sources: [],
        failureReason,
        model: null,
      });

    try {
      const editions = editionChain(
        access.event.id,
        await this.chat.listEditionChain(org.organizationId, access.event.id),
      );
      const refs = new RefRegistry();
      const system = milaChatSystem({
        today: todayInBrussels(),
        editions: formatEditions(editions, refs),
      });
      const tools = this.tools.build(org, access, editions, refs, answer);
      const stored = await this.chat.listMessages(conversation);
      const messages = historyForModel(stored, blockLines(await this.blocksOf(org, stored)));
      const turnSignal = AbortSignal.any([
        AbortSignal.timeout(CHAT_LIMITS.turnTimeoutMs),
        ...(signal ? [signal] : []),
      ]);

      const models = featureModels('mila_chat', this.availability.providers);
      for (const [index, model] of models.entries()) {
        const attempt = await this.agent.attempt(org, model, index, {
          system,
          messages,
          tools,
          writer,
          signal: turnSignal,
        });
        if (attempt.capReached) return await fail('cap_reached');
        if (attempt.error === undefined) {
          const failure = turnFailure(attempt);
          if (failure) return await fail(failure);
          const { text, sources } = resolveMarkers(attempt.text, refs);
          return await this.chat.finishMessage(answer, {
            status: 'done',
            content: text.trim(),
            sources,
            failureReason: null,
            model,
          });
        }
        this.logger.warn(`mila_chat on ${model} failed: ${describeError(attempt.error)}`);
        if (!mayFallBack({ text: attempt.text, stopped: turnSignal.aborted })) break;
      }
      return await fail('failed');
    } catch (error) {
      this.logger.error(`Mila's answer ${answer.id} failed: ${describeError(error)}`);
      return await fail('failed');
    }
  }

  private blocksOf(
    org: OrgContext,
    messages: readonly MilaMessageRow[],
  ): Promise<ProposalBlockRow[]> {
    return this.chat.listProposalBlocks(
      org.organizationId,
      messages.filter((message) => message.role === 'assistant').map((message) => message.id),
    );
  }

  private async findOwn(org: OrgContext, access: EventAccess, conversationId: string) {
    const conversation = await this.chat.findConversation(ownerOf(org, access), conversationId);
    if (!conversation) throw new NotFoundException('Conversation not found');
    return conversation;
  }
}

/** The history's line for each block, by the answer that started it. */
function blockLines(blocks: readonly ProposalBlockRow[]): Map<string, string[]> {
  const lines = new Map<string, string[]>();
  for (const { messageId, run, proposals } of blocks) {
    const line = proposalBlockLine({
      feature: run.feature,
      status: run.status,
      proposals,
      dropped: run.dropped,
    });
    lines.set(messageId, [...(lines.get(messageId) ?? []), line]);
  }
  return lines;
}

const ownerOf = (org: OrgContext, access: EventAccess): ConversationOwner => ({
  organizationId: org.organizationId,
  eventId: access.event.id,
  userId: org.userId,
});
