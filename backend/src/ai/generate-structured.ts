import { generateText, NoObjectGeneratedError, Output } from 'ai';
import type { z } from 'zod';
import type { AiUsageOutcome } from '../db/schema/index.js';
import type { ModelId } from './model-catalog.js';
import type { AiModelResolver } from './model-resolver.js';

/** How long one model call may take. */
export const AI_CALL_TIMEOUT_MS = 60_000;

/** Why no output could be produced. Callers fall back to showing nothing new. */
export class AiUnavailableError extends Error {
  constructor(
    readonly reason: 'not_configured' | 'cap_reached' | 'failed',
    message: string,
  ) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

/** What is asked of the model, and the shape its answer must have. */
export interface StructuredPrompt<T> {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
}

/** One call to a model. `attempt`: 0 for the first model in the list, 1 for its fallback. */
export interface StructuredCall {
  model: ModelId;
  attempt: number;
}

export interface FinishedCall extends StructuredCall {
  outcome: Exclude<AiUsageOutcome, 'cap_reached'>;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  /** Set when the call failed. */
  error: string | null;
}

export interface StructuredOptions {
  /** The models to try, in order. */
  models: ModelId[];
  resolver: AiModelResolver;
  /** Runs before every call; throwing stops the generation (a budget that is used up). */
  beforeCall?: (call: StructuredCall) => Promise<void> | void;
  /** Runs after every call, also a failed one (booking its usage). */
  afterCall?: (call: FinishedCall) => Promise<void> | void;
}

export interface StructuredResult<T> {
  output: T;
  model: ModelId;
}

/**
 * Asks a model for output in the given shape. Each model in the list is tried in turn: once more
 * on the same model when its output didn't match the schema, the next model after any other
 * failure. Throws AiUnavailableError when none of them delivers. No framework and no database, so
 * the app (AiClient) and the evals make exactly the same calls.
 */
export async function generateStructured<T>(
  request: StructuredPrompt<T>,
  { models, resolver, beforeCall, afterCall }: StructuredOptions,
): Promise<StructuredResult<T>> {
  for (const [attempt, model] of models.entries()) {
    for (let tries = 0; tries < 2; tries++) {
      const call = { model, attempt };
      await beforeCall?.(call);
      const { output, ...finished } = await callModel(request, resolver, model);
      await afterCall?.({ ...call, ...finished });
      if (output !== undefined) return { output, model };
      if (finished.outcome !== 'invalid_output') break;
    }
  }
  throw new AiUnavailableError('failed', 'Every model failed');
}

/** One call; a failure is an outcome, not an exception. */
async function callModel<T>(
  { schema, system, prompt }: StructuredPrompt<T>,
  resolver: AiModelResolver,
  model: ModelId,
): Promise<Omit<FinishedCall, keyof StructuredCall> & { output?: T }> {
  const started = Date.now();
  try {
    const result = await generateText({
      model: resolver.resolve(model),
      output: Output.object({ schema }),
      system,
      prompt,
      maxRetries: 1,
      timeout: AI_CALL_TIMEOUT_MS,
    });
    return {
      output: result.output,
      outcome: 'success',
      durationMs: Date.now() - started,
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
      error: null,
    };
  } catch (error) {
    const usage = NoObjectGeneratedError.isInstance(error) ? error.usage : undefined;
    return {
      outcome: classify(error),
      durationMs: Date.now() - started,
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      error: describeError(error),
    };
  }
}

function classify(error: unknown): FinishedCall['outcome'] {
  if (NoObjectGeneratedError.isInstance(error)) return 'invalid_output';
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return 'timeout';
  }
  return 'error';
}

/** An error in one line for `ai_usage` and the logs. */
export function describeError(error: unknown): string {
  return (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 500);
}
