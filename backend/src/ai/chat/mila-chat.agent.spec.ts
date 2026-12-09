import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import type { OrgContext } from '../../authz/org-context.js';
import type { AiUsageService } from '../ai-usage.service.js';
import type { MilaChatWriter } from './chat.api-schemas.js';
import { MilaChatAgent } from './mila-chat.agent.js';

type CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];
type StreamPart =
  Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream'] extends ReadableStream<infer P>
    ? P
    : never;

const org = { organizationId: 'org-1', userId: 'user-1' } as OrgContext;

/** An agent on a mock model, with what it booked and what it streamed. */
function agentOn(doStream: (options: CallOptions) => ReadableStream<StreamPart>) {
  const booked: { outcome: string; inputTokens: number }[] = [];
  const model = new MockLanguageModelV4({
    doStream: async (options) => ({ stream: doStream(options) }),
  });
  const agent = new MilaChatAgent({ resolve: () => model }, {
    withinCap: async () => true,
    record: async (row: { outcome: string; inputTokens: number }) => {
      booked.push(row);
    },
  } as unknown as AiUsageService);
  const writer: MilaChatWriter = { write: () => undefined };
  const turn = (signal: AbortSignal) =>
    agent.attempt(org, 'openai:gpt-5.4', 0, {
      system: 'Je bent Mila.',
      messages: [{ role: 'user', content: 'Hallo' }],
      tools: {},
      writer,
      signal,
    });
  return { turn, booked };
}

/** A model that starts and then waits until it is aborted. */
const hanging = (options: CallOptions) =>
  new ReadableStream<StreamPart>({
    start(controller) {
      controller.enqueue({ type: 'stream-start', warnings: [] });
      options.abortSignal?.addEventListener('abort', () =>
        controller.error(options.abortSignal?.reason),
      );
    },
  });

describe('MilaChatAgent', () => {
  it('books a turn that ran out of time as a timeout', async () => {
    const { turn, booked } = agentOn(hanging);

    const attempt = await turn(AbortSignal.timeout(20));

    expect(attempt.error).toBeDefined();
    expect(booked.map((row) => row.outcome)).toEqual(['timeout']);
  });

  it('books a turn the organizer stopped as an error, not a timeout', async () => {
    const { turn, booked } = agentOn(hanging);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);

    await turn(stop.signal);

    expect(booked.map((row) => row.outcome)).toEqual(['error']);
  });
});
