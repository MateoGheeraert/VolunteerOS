import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MilaChatEvent } from '../src/ai/chat/chat.api-schemas.js';
import {
  activityLog,
  aiUsage,
  event,
  milaConversation,
  milaMessage,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/**
 * Mila's chat end to end (docs/info.md §7.13): a streamed answer from a scripted model that reads
 * the budget with a tool, cites it, and has an unknown marker dropped; earlier editions; who may
 * see a conversation; the limits; and the soft delete.
 */

/** The provider types, taken from the mock so the test needs no extra package. */
type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];
type LanguageModelV4StreamPart =
  Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream'] extends ReadableStream<infer P>
    ? P
    : never;

type Step = (call: LanguageModelV4CallOptions) => LanguageModelV4StreamPart[];

/** The model's steps for the next question, in order; each test sets them. */
let script: Step[] = [];
let calls: LanguageModelV4CallOptions[] = [];

const usage = {
  inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 100, text: 100, reasoning: 0 },
};
const toolCall = (toolName: string, input: object): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'tool-call', toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) },
  { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
];
const answer = (...pieces: string[]): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: 't' },
  ...pieces.map((delta) => ({ type: 'text-delta' as const, id: 't', delta })),
  { type: 'text-end', id: 't' },
  { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
];

const model = new MockLanguageModelV4({
  doStream: async (options) => {
    calls.push(options);
    const step = script[calls.length - 1];
    if (!step) throw new Error(`No step ${calls.length} scripted`);
    return { stream: simulateReadableStream({ chunks: step(options) }) };
  },
});

/** The text of what the model was sent at a step: tool results included. */
const sent = (call: LanguageModelV4CallOptions | undefined) => JSON.stringify(call?.prompt ?? []);

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ model });
});
afterAll(() => t.close());

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number, hour = 14) =>
  new Date(Date.now() + days * DAY_MS + hour * 60 * 60 * 1000).toISOString();

let admin: TestClient;
let orgId: string;
let eventId: string;
let previousId: string;
let beerId: string;
let tentId: string;

beforeEach(async () => {
  await t.reset();
  script = [];
  calls = [];
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('Chiro Sint-Jan')).id;
  previousId = (
    await admin.createEvent({
      name: 'Kerstmarkt 2025',
      startsAt: inDays(-340),
      endsAt: inDays(-340, 22),
    })
  ).id;
  eventId = (
    await admin.createEvent({
      name: 'Kerstmarkt 2026',
      startsAt: inDays(25),
      endsAt: inDays(25, 22),
      previousEditionId: previousId,
    })
  ).id;
  await t.clearRuns();
  beerId = await budgetLine(eventId, { type: 'expense', title: 'Bier', estimatedCents: 48000 });
  tentId = await budgetLine(previousId, {
    type: 'expense',
    title: 'Tent',
    estimatedCents: 80000,
    actualCents: 76000,
    notes: 'Bel Jan op 0470 12 34 56',
  });
});

async function budgetLine(id: string, body: object): Promise<string> {
  const res = await admin.post(`/api/events/${id}/budget-entries`, body);
  if (res.status !== 201) throw new Error(`budget line: ${res.status} ${res.text}`);
  return (res.body as { id: string }).id;
}

/** Asks a question and returns the status and the stream's lines. */
async function ask(client: TestClient, body: object, event = eventId) {
  const res = await client.post(`/api/events/${event}/ai/chat`, body);
  const events =
    res.status === 200
      ? res.text
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => JSON.parse(line) as MilaChatEvent)
      : [];
  return { status: res.status, body: res.body as unknown, events };
}

const last = (events: MilaChatEvent[]) => events.at(-1);

describe('asking Mila', () => {
  it('streams an answer that reads the budget with a tool and cites the line it used', async () => {
    script = [
      () => toolCall('get_budget', {}),
      () => answer('Voor het bier is ', '€ 480,00 geraamd [B1]. ', 'Vorig jaar ook [B7].'),
    ];

    const { status, events } = await ask(admin, { question: 'Hoeveel kost het bier?' });

    expect(status).toBe(200);
    expect(events[0]).toMatchObject({
      type: 'start',
      conversation: { title: 'Hoeveel kost het bier?' },
      question: { role: 'user', content: 'Hoeveel kost het bier?', status: 'done' },
      answer: { role: 'assistant', status: 'answering' },
    });
    expect(events).toContainEqual({ type: 'tool', name: 'get_budget' });
    expect(events.filter((e) => e.type === 'text').map((e) => e.delta)).toEqual([
      'Voor het bier is ',
      '€ 480,00 geraamd [B1]. ',
      'Vorig jaar ook [B7].',
    ]);
    expect(last(events)).toMatchObject({
      type: 'done',
      answer: {
        status: 'done',
        content: 'Voor het bier is € 480,00 geraamd [B1]. Vorig jaar ook.',
        sources: [{ ref: 'B1', type: 'budget_entry', id: beerId, eventId, label: 'Bier' }],
      },
    });

    // The second step saw the tool's result.
    expect(sent(calls[1])).toContain('[B1] Uitgave · Bier · geraamd € 480,00');

    // Each step is booked under the chat.
    const booked = await t.db.select().from(aiUsage).where(eq(aiUsage.organizationId, orgId));
    expect(booked.map((row) => [row.feature, row.outcome, row.model])).toEqual([
      ['mila_chat', 'success', 'openai:gpt-5.4'],
      ['mila_chat', 'success', 'openai:gpt-5.4'],
    ]);
  });

  it('keeps the conversation, and continues it with the earlier messages', async () => {
    script = [() => answer('Dag! Waarmee kan ik helpen?')];
    const first = await ask(admin, { question: 'Hallo Mila' });
    const start = first.events[0];
    if (start?.type !== 'start') throw new Error('no start');
    const conversationId = start.conversation.id;

    calls = [];
    script = [() => answer('Graag gedaan.')];
    const second = await ask(admin, { conversationId, question: 'Bedankt' });
    expect(last(second.events)).toMatchObject({ type: 'done' });
    expect(sent(calls[0])).toContain('Hallo Mila');
    expect(sent(calls[0])).toContain('Dag! Waarmee kan ik helpen?');

    const list = await admin.get(`/api/events/${eventId}/ai/chat/conversations`);
    expect(list.body).toMatchObject([{ id: conversationId, title: 'Hallo Mila' }]);
    const detail = await admin.get(
      `/api/events/${eventId}/ai/chat/conversations/${conversationId}`,
    );
    expect(
      (detail.body as { messages: { role: string; content: string }[] }).messages.map((m) => [
        m.role,
        m.content,
      ]),
    ).toEqual([
      ['user', 'Hallo Mila'],
      ['assistant', 'Dag! Waarmee kan ik helpen?'],
      ['user', 'Bedankt'],
      ['assistant', 'Graag gedaan.'],
    ]);
  });

  it('reads a previous edition, without the notes of its budget lines', async () => {
    script = [
      () => toolCall('get_budget', { edition: 'E2' }),
      () => answer('Vorig jaar kostte de tent € 760,00 [B1].'),
    ];

    const { events } = await ask(admin, { question: 'Wat kostte de tent vorig jaar?' });

    expect(sent(calls[0])).toContain('Kerstmarkt 2025');
    expect(sent(calls[1])).toContain('[B1] Uitgave · Tent');
    expect(sent(calls[1])).not.toContain('0470');
    expect(last(events)).toMatchObject({
      type: 'done',
      answer: { sources: [{ type: 'budget_entry', id: tentId, eventId: previousId }] },
    });
  });

  it('fails with step_limit when she is still reading after 8 steps', async () => {
    script = Array.from({ length: 8 }, () => () => toolCall('get_tasks', {}));

    const { events } = await ask(admin, { question: 'Wat ontbreekt er nog?' });

    expect(calls).toHaveLength(8);
    expect(last(events)).toMatchObject({
      type: 'failed',
      answer: { status: 'failed', failureReason: 'step_limit', content: '' },
    });
  });
});

describe('limits', () => {
  it('answers rate_limited from the 61st question in an hour, without calling the model', async () => {
    const [conversation] = await t.db
      .insert(milaConversation)
      .values({ organizationId: orgId, eventId, userId: await userIdOf(admin), title: 'Veel' })
      .returning();
    await t.db.insert(milaMessage).values(
      Array.from({ length: 60 }, () => ({
        conversationId: conversation!.id,
        organizationId: orgId,
        role: 'assistant' as const,
        content: 'Antwoord',
        status: 'done' as const,
      })),
    );

    const { status, events } = await ask(admin, { question: 'Nog eentje?' });

    expect(status).toBe(200);
    expect(calls).toHaveLength(0);
    expect(last(events)).toMatchObject({
      type: 'failed',
      answer: { failureReason: 'rate_limited' },
    });

    // Asking again while refused doesn't push the limit further out.
    await t.db.delete(milaMessage).where(eq(milaMessage.content, 'Antwoord'));
    script = [() => answer('Ja hoor.')];
    expect(last((await ask(admin, { question: 'En nu?' })).events)).toMatchObject({ type: 'done' });
  });

  it('answers cap_reached once the monthly budget is used up', async () => {
    await t.db.insert(aiUsage).values({
      organizationId: orgId,
      feature: 'budget_review',
      trigger: 'on_demand',
      model: 'openai:gpt-5.4-mini',
      promptVersion: 'x',
      outcome: 'success',
      inputTokens: 0,
      outputTokens: 0,
      costMillicents: 2_000_000,
      durationMs: 0,
    });

    const { events } = await ask(admin, { question: 'Hoe staat de begroting ervoor?' });

    expect(calls).toHaveLength(0);
    expect(last(events)).toMatchObject({
      type: 'failed',
      answer: { failureReason: 'cap_reached' },
    });
  });

  it('refuses on an archived event, before anything streams', async () => {
    await t.db.update(event).set({ status: 'archived' }).where(eq(event.id, eventId));

    const res = await ask(admin, { question: 'Hallo?' });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ message: 'An archived event cannot be changed' });
  });
});

describe('whose conversation', () => {
  it("is the asker's own: another manager of the event doesn't see it", async () => {
    script = [() => answer('Hallo!')];
    const start = (await ask(admin, { question: 'Hallo' })).events[0];
    if (start?.type !== 'start') throw new Error('no start');

    const { client: mo, user } = await t.inviteMember(admin, orgId, 'Mo Member', 'mo@example.com');
    await admin.post(`/api/events/${eventId}/members`, { userId: user.id, role: 'manager' });

    const list = await mo.get(`/api/events/${eventId}/ai/chat/conversations`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
    const detail = await mo.get(
      `/api/events/${eventId}/ai/chat/conversations/${start.conversation.id}`,
    );
    expect(detail.status).toBe(404);
    const continued = await ask(mo, { conversationId: start.conversation.id, question: 'Ik ook' });
    expect(continued.status).toBe(404);
  });

  it('gives another organization a 404 for the event', async () => {
    const other = t.client();
    await other.signUp('Olga Other', 'olga@example.com');
    await other.createOrganization('KLJ Merkem');

    const res = await ask(other, { question: 'Wat kost het bier?' });
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it('deletes softly: gone for the organizer and for Mila, kept in the database', async () => {
    script = [() => answer('Hallo!')];
    const start = (await ask(admin, { question: 'Hallo' })).events[0];
    if (start?.type !== 'start') throw new Error('no start');
    const id = start.conversation.id;

    const res = await admin.delete(`/api/events/${eventId}/ai/chat/conversations/${id}`);
    expect(res.status).toBe(204);

    expect((await admin.get(`/api/events/${eventId}/ai/chat/conversations`)).body).toEqual([]);
    expect((await admin.get(`/api/events/${eventId}/ai/chat/conversations/${id}`)).status).toBe(
      404,
    );
    const [row] = await t.db.select().from(milaConversation).where(eq(milaConversation.id, id));
    expect(row?.deletedAt).not.toBeNull();
    const logged = await t.db
      .select({ action: activityLog.action })
      .from(activityLog)
      .where(and(eq(activityLog.entityType, 'mila_conversation'), eq(activityLog.entityId, id)));
    expect(logged.map((entry) => entry.action).sort()).toEqual(['created', 'deleted']);
  });
});

async function userIdOf(client: TestClient): Promise<string> {
  const res = await client.get('/api/auth/get-session');
  return (res.body as { user: { id: string } }).user.id;
}
