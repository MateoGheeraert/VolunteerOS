import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AiUnavailableError,
  generateStructured,
  type FinishedCall,
} from './generate-structured.js';
import type { ModelId } from './model-catalog.js';

const request = { schema: z.object({ title: z.string() }), system: 'You are Mila.', prompt: 'Hi' };

/** A model that answers these in turn; an Error is thrown instead. */
function scripted(...answers: (string | Error)[]): LanguageModel {
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const answer = answers.shift() ?? new Error('no answer left');
      if (answer instanceof Error) throw answer;
      return {
        content: [{ type: 'text', text: answer }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 20, text: 20, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
}

const GOOD = JSON.stringify({ title: 'Tent huren' });
const BAD = JSON.stringify({ titel: 'Tent huren' });
const A: ModelId = 'openai:a';
const B: ModelId = 'openai:b';

async function generate(models: Partial<Record<ModelId, LanguageModel>>) {
  const calls: FinishedCall[] = [];
  const ids = Object.keys(models) as ModelId[];
  const run = generateStructured(request, {
    models: ids,
    resolver: { resolve: (id) => models[id]! },
    afterCall: (call) => {
      calls.push(call);
    },
  });
  const result = await run.catch((error: unknown) => error);
  return { result, calls, outcomes: calls.map((call) => [call.model, call.attempt, call.outcome]) };
}

describe('generateStructured', () => {
  it('returns the validated output and reports the call', async () => {
    const { result, calls } = await generate({ [A]: scripted(GOOD) });
    expect(result).toEqual({ output: { title: 'Tent huren' }, model: A });
    expect(calls).toMatchObject([
      { model: A, outcome: 'success', inputTokens: 100, outputTokens: 20, error: null },
    ]);
  });

  it('asks the same model once more when the output does not fit the schema', async () => {
    const { result, outcomes } = await generate({ [A]: scripted(BAD, GOOD) });
    expect(result).toMatchObject({ output: { title: 'Tent huren' } });
    expect(outcomes).toEqual([
      [A, 0, 'invalid_output'],
      [A, 0, 'success'],
    ]);
  });

  it('books the tokens of output that was thrown away', async () => {
    const { calls } = await generate({ [A]: scripted(BAD, GOOD) });
    expect(calls[0]).toMatchObject({ inputTokens: 100, outputTokens: 20 });
  });

  it('falls back to the next model: after two bad outputs, or right after another failure', async () => {
    const twice = await generate({ [A]: scripted(BAD, BAD), [B]: scripted(GOOD) });
    expect(twice.result).toMatchObject({ model: B });
    expect(twice.outcomes).toEqual([
      [A, 0, 'invalid_output'],
      [A, 0, 'invalid_output'],
      [B, 1, 'success'],
    ]);

    const down = await generate({ [A]: scripted(new Error('down')), [B]: scripted(GOOD) });
    expect(down.result).toMatchObject({ model: B });
    expect(down.outcomes).toEqual([
      [A, 0, 'error'],
      [B, 1, 'success'],
    ]);
  });

  it('is unavailable when every model failed', async () => {
    const { result } = await generate({ [A]: scripted(new Error('down')) });
    expect(result).toBeInstanceOf(AiUnavailableError);
    expect(result).toMatchObject({ reason: 'failed' });
  });

  it('makes no call once the hook before it throws', async () => {
    const calls: FinishedCall[] = [];
    const stopped = generateStructured(request, {
      models: [A, B],
      resolver: { resolve: () => scripted(GOOD) },
      beforeCall: () => {
        throw new AiUnavailableError('cap_reached', 'used up');
      },
      afterCall: (call) => {
        calls.push(call);
      },
    });
    await expect(stopped).rejects.toMatchObject({ reason: 'cap_reached' });
    expect(calls).toEqual([]);
  });
});
