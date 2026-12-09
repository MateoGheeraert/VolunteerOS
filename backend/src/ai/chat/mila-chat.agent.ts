import { Inject, Injectable } from '@nestjs/common';
import { stepCountIs, streamText, type ModelMessage, type ToolSet } from 'ai';
import type { OrgContext } from '../../authz/org-context.js';
import type { AiUsageOutcome } from '../../db/schema/index.js';
import { AiUsageService } from '../ai-usage.service.js';
import { describeError } from '../generate-structured.js';
import { costMillicents, priceOf, type ModelId } from '../model-catalog.js';
import { AI_MODEL_RESOLVER, type AiModelResolver } from '../model-resolver.js';
import { CHAT_LIMITS, type AttemptOutcome } from './chat-rules.js';
import type { MilaChatWriter } from './chat.api-schemas.js';
import { isChatTool } from './chat.types.js';
import { MILA_CHAT_PROMPT_VERSION } from './mila-chat.prompt.js';

/** The id of her answer's text in the UI message. */
const TEXT_PART = 'text';

/** Between the text of two steps, so "Ik kijk even." and the answer don't run together. */
const STEP_BREAK = '\n\n';

/** What a turn hands each model: the same for the first provider and the fallback. */
export interface ChatTurnInput {
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  writer: MilaChatWriter;
  /** Aborted by the organizer leaving or stopping her, or by the turn's timeout. */
  signal: AbortSignal;
}

/** What one model managed in a turn. */
export interface Attempt extends AttemptOutcome {
  steps: number;
  error: unknown;
  capReached: boolean;
}

/** The budget ran out between two steps of a turn. */
class CapReachedError extends Error {}

/**
 * One model's go at a chat turn: the AI SDK's agent loop (`streamText` with tools, docs/adr/0001),
 * its text streamed to the organizer as it comes, and every step booked in `ai_usage` under
 * `mila_chat`. Problems are returned, not thrown: the service decides how the turn ends.
 */
@Injectable()
export class MilaChatAgent {
  constructor(
    @Inject(AI_MODEL_RESOLVER) private readonly resolver: AiModelResolver,
    private readonly usage: AiUsageService,
  ) {}

  async attempt(
    org: OrgContext,
    model: ModelId,
    attemptIndex: number,
    turn: ChatTurnInput,
  ): Promise<Attempt> {
    const result: Attempt = {
      text: '',
      steps: 0,
      finishReason: undefined,
      error: undefined,
      capReached: false,
    };
    /**
     * Books one model call. A call that failed or was cut off is booked without tokens, as the
     * provider reported none (as for the other features, generate-structured.ts).
     */
    const book = (
      outcome: AiUsageOutcome,
      durationMs: number,
      tokens = { inputTokens: 0, outputTokens: 0 },
      error?: string,
    ) =>
      this.usage.record({
        organizationId: org.organizationId,
        runId: null,
        feature: 'mila_chat',
        trigger: 'on_demand',
        model,
        promptVersion: MILA_CHAT_PROMPT_VERSION,
        attempt: attemptIndex,
        outcome,
        ...tokens,
        costMillicents: costMillicents(priceOf(model), tokens),
        durationMs,
        ...(error === undefined ? {} : { error }),
      });

    const withinCap = async () => {
      if (await this.usage.withinCap(org.organizationId, 'on_demand')) return true;
      await book('cap_reached', 0);
      return false;
    };
    if (!(await withinCap())) return { ...result, capReached: true };

    let stepStarted = Date.now();
    let stepWrote = false;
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
          stepWrote = false;
          break;
        case 'text-delta': {
          if (result.text === '') turn.writer.write({ type: 'text-start', id: TEXT_PART });
          const delta = !stepWrote && result.text !== '' ? STEP_BREAK + part.text : part.text;
          stepWrote = true;
          result.text += delta;
          turn.writer.write({ type: 'text-delta', id: TEXT_PART, delta });
          break;
        }
        case 'tool-call':
          // A tool she made up gets an error from the SDK, not a line in the chat.
          if (isChatTool(part.toolName)) {
            turn.writer.write({
              type: 'data-reading',
              data: { tool: part.toolName },
              transient: true,
            });
          }
          break;
        case 'finish-step':
          result.steps++;
          await book('success', Date.now() - stepStarted, {
            inputTokens: part.usage.inputTokens ?? 0,
            outputTokens: part.usage.outputTokens ?? 0,
          });
          break;
        case 'finish':
          result.finishReason = part.finishReason;
          break;
        case 'error':
          result.error = part.error;
          break;
        case 'abort':
          // The signal's reason says why: a TimeoutError, or the organizer stopping her.
          result.error = turn.signal.reason ?? new Error('aborted');
          break;
      }
    }

    if (result.text !== '') turn.writer.write({ type: 'text-end', id: TEXT_PART });

    if (result.error !== undefined) {
      if (isCapReached(result.error)) return { ...result, capReached: true };
      const cause = turn.signal.aborted ? turn.signal.reason : result.error;
      await book(
        isTimeout(cause) ? 'timeout' : 'error',
        Date.now() - stepStarted,
        undefined,
        describeError(result.error),
      );
    }
    return result;
  }
}

/** The cap error may come wrapped by the SDK. */
function isCapReached(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof CapReachedError) return true;
  }
  return false;
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === 'TimeoutError';
