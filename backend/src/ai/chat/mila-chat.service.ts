import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { stepCountIs, streamText, type ToolSet } from 'ai';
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
import { AiUsageService } from '../ai-usage.service.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { costMillicents, featureModels, priceOf, type ModelId } from '../model-catalog.js';
import { AI_MODEL_RESOLVER, type AiModelResolver } from '../model-resolver.js';
import { RefRegistry, resolveMarkers } from './chat-refs.js';
import {
  CHAT_LIMITS,
  conversationTitle,
  editionChain,
  historyForModel,
  turnAllowed,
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
import { MILA_CHAT_PROMPT_VERSION, milaChatSystem } from './mila-chat.prompt.js';
import { MilaChatRepository, type ConversationOwner } from './mila-chat.repository.js';
import { MilaChatTools } from './mila-chat.tools.js';

/** How long a whole turn may take, all steps together. */
export const CHAT_TURN_TIMEOUT_MS = 180_000;

const HOUR_MS = 60 * 60 * 1000;

/** The ids of her answer's text and of her saved answer in the UI message. */
const TEXT_PART = 'text';
const ANSWER_PART = 'answer';

/** A question stored and waiting for Mila's answer. */
export interface ChatTurn {
  conversation: MilaConversationRow;
  answer: MilaMessageRow;
  /** False over the hourly limit: the answer is already stored as failed. */
  allowed: boolean;
}

/** The budget ran out between two steps of a turn. */
class CapReachedError extends Error {}

/** What one model managed in a turn. */
interface Attempt {
  text: string;
  steps: number;
  finishReason: string | undefined;
  error: unknown;
  capReached: boolean;
}

/**
 * Mila's chat (docs/info.md §7.13). A turn is a stored question and answer, not a run: it
 * streams while the organizer waits. Her model calls are booked in `ai_usage` under `mila_chat`.
 * She only reads; proposals from the chat come with card 145.
 */
@Injectable()
export class MilaChatService {
  private readonly logger = new Logger(MilaChatService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @Inject(AI_MODEL_RESOLVER) private readonly resolver: AiModelResolver,
    private readonly availability: AiAvailability,
    private readonly usage: AiUsageService,
    private readonly chat: MilaChatRepository,
    private readonly tools: MilaChatTools,
  ) {}

  async list(org: OrgContext, access: EventAccess): Promise<MilaConversationDto[]> {
    const rows = await this.chat.listConversations(ownerOf(org, access));
    return rows.map(toMilaConversationDto);
  }

  async get(
    org: OrgContext,
    access: EventAccess,
    conversationId: string,
  ): Promise<MilaConversationDetailDto> {
    const conversation = await this.findOwn(org, access, conversationId);
    const messages = await this.chat.listMessages(conversation);
    return { ...toMilaConversationDto(conversation), messages: messages.map(toMilaMessageDto) };
  }

  /** A soft delete: hidden and no longer read by Mila, but kept (§7.13). */
  async delete(org: OrgContext, access: EventAccess, conversationId: string): Promise<void> {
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
    const allowed = turnAllowed(
      await this.chat.countTurnsSince(org.organizationId, new Date(Date.now() - HOUR_MS)),
    );

    return this.db.transaction(async (tx) => {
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
    writer.write({ type: 'data-answer', id: ANSWER_PART, data: toMilaMessageDto(finished) });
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
        await this.chat.listEditions(org.organizationId),
      );
      const refs = new RefRegistry();
      const system = milaChatSystem({
        today: todayInBrussels(),
        editions: formatEditions(editions, refs),
      });
      const tools = this.tools.build(org, editions, refs);
      const messages = historyForModel(await this.chat.listMessages(conversation));
      const turnSignal = AbortSignal.any([
        AbortSignal.timeout(CHAT_TURN_TIMEOUT_MS),
        ...(signal ? [signal] : []),
      ]);

      const models = featureModels('mila_chat', this.availability.providers);
      for (const [index, model] of models.entries()) {
        const attempt = await this.attempt(org, model, index, {
          system,
          messages,
          tools,
          writer,
          signal: turnSignal,
        });
        if (attempt.capReached) return await fail('cap_reached');
        if (attempt.error === undefined) {
          if (attempt.text.trim() === '') {
            return await fail(attempt.finishReason === 'tool-calls' ? 'step_limit' : 'failed');
          }
          const { text, sources } = resolveMarkers(attempt.text, refs);
          return await this.chat.finishMessage(answer, {
            status: 'done',
            content: text.trim(),
            sources,
            failureReason: null,
            model,
          });
        }
        this.logger.warn(`mila_chat on ${model} failed: ${describe(attempt.error)}`);
        // Once she has said something, another model would start over in front of the organizer.
        if (attempt.text !== '' || signal?.aborted) break;
      }
      return await fail('failed');
    } catch (error) {
      this.logger.error(`Mila's answer ${answer.id} failed: ${describe(error)}`);
      return await fail('failed');
    }
  }

  /** One model's go at the turn: its steps, each booked, and the text streamed as it comes. */
  private async attempt(
    org: OrgContext,
    model: ModelId,
    attemptIndex: number,
    turn: {
      system: string;
      messages: ReturnType<typeof historyForModel>;
      tools: ToolSet;
      writer: MilaChatWriter;
      signal: AbortSignal;
    },
  ): Promise<Attempt> {
    const booked = {
      organizationId: org.organizationId,
      runId: null,
      feature: 'mila_chat' as const,
      trigger: 'on_demand' as const,
      model,
      promptVersion: MILA_CHAT_PROMPT_VERSION,
      attempt: attemptIndex,
    };
    const result: Attempt = {
      text: '',
      steps: 0,
      finishReason: undefined,
      error: undefined,
      capReached: false,
    };

    const withinCap = async () => {
      if (await this.usage.withinCap(org.organizationId, 'on_demand')) return true;
      await this.usage.record({
        ...booked,
        outcome: 'cap_reached',
        inputTokens: 0,
        outputTokens: 0,
        costMillicents: 0,
        durationMs: 0,
      });
      return false;
    };
    if (!(await withinCap())) return { ...result, capReached: true };

    let stepStarted = Date.now();
    const stream = streamText({
      model: this.resolver.resolve(model),
      system: turn.system,
      messages: turn.messages,
      tools: turn.tools,
      stopWhen: stepCountIs(CHAT_LIMITS.stepsPerTurn),
      maxRetries: 1,
      abortSignal: turn.signal,
      prepareStep: async ({ stepNumber }) => {
        // The first step was checked above; every later one costs too.
        if (stepNumber > 0 && !(await withinCap())) throw new CapReachedError();
        return undefined;
      },
    });

    for await (const part of stream.fullStream) {
      switch (part.type) {
        case 'start-step':
          stepStarted = Date.now();
          break;
        case 'text-delta':
          if (result.text === '') turn.writer.write({ type: 'text-start', id: TEXT_PART });
          result.text += part.text;
          turn.writer.write({ type: 'text-delta', id: TEXT_PART, delta: part.text });
          break;
        case 'tool-call':
          turn.writer.write({
            type: 'data-reading',
            data: { tool: part.toolName },
            transient: true,
          });
          break;
        case 'finish-step': {
          result.steps++;
          const tokens = {
            inputTokens: part.usage.inputTokens ?? 0,
            outputTokens: part.usage.outputTokens ?? 0,
          };
          await this.usage.record({
            ...booked,
            ...tokens,
            outcome: 'success',
            costMillicents: costMillicents(priceOf(model), tokens),
            durationMs: Date.now() - stepStarted,
          });
          break;
        }
        case 'finish':
          result.finishReason = part.finishReason;
          break;
        case 'error':
        case 'abort':
          result.error = part.type === 'error' ? part.error : new Error('aborted');
          break;
      }
    }

    if (result.text !== '') turn.writer.write({ type: 'text-end', id: TEXT_PART });

    if (result.error !== undefined) {
      if (isCapReached(result.error)) return { ...result, capReached: true };
      await this.usage.record({
        ...booked,
        outcome: isTimeout(result.error) ? 'timeout' : 'error',
        inputTokens: 0,
        outputTokens: 0,
        costMillicents: 0,
        durationMs: Date.now() - stepStarted,
        error: describe(result.error),
      });
    }
    return result;
  }

  private async findOwn(org: OrgContext, access: EventAccess, conversationId: string) {
    const conversation = await this.chat.findConversation(ownerOf(org, access), conversationId);
    if (!conversation) throw new NotFoundException('Conversation not found');
    return conversation;
  }
}

const ownerOf = (org: OrgContext, access: EventAccess): ConversationOwner => ({
  organizationId: org.organizationId,
  eventId: access.event.id,
  userId: org.userId,
});

/** The cap error may come wrapped by the SDK. */
function isCapReached(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof CapReachedError) return true;
  }
  return false;
}

const isTimeout = (error: unknown) =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

const describe = (error: unknown) =>
  (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 500);
