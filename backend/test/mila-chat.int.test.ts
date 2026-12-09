import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MilaChatData } from '../src/ai/chat/chat.api-schemas.js';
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
/** A step that says something first and then reads on with a tool. */
const sayThenToolCall = (
  text: string,
  toolName: string,
  input: object,
): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: text },
  { type: 'text-end', id: 't' },
  ...toolCall(toolName, input).slice(1),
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

type Chunk = { type: string; data?: unknown; delta?: string };

/**
 * Asks a question and reads the answer stream (Server-Sent Events of UI message chunks): the
 * conversation it went to, the tools she read with, her text, and her saved answer.
 */
async function ask(client: TestClient, body: object, event = eventId) {
  const res = await client.post(`/api/events/${event}/ai/chat`, body);
  const chunks =
    res.status === 200
      ? res.text
          .split('\n')
          .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
          .map((line) => JSON.parse(line.slice('data: '.length)) as Chunk)
      : [];
  const data = <K extends keyof MilaChatData>(name: K) =>
    chunks.filter((c) => c.type === `data-${name}`).map((c) => c.data as MilaChatData[K]);
  return {
    status: res.status,
    body: res.body as unknown,
    chunks,
    conversation: data('conversation')[0],
    reads: data('reading').map((reading) => reading.tool),
    deltas: chunks.filter((c) => c.type === 'text-delta').map((c) => c.delta),
    answer: data('answer').at(-1),
  };
}

describe('asking Mila', () => {
  it('streams an answer that reads the budget with a tool and cites the line it used', async () => {
    script = [
      () => toolCall('get_budget', {}),
      () => answer('Voor het bier is ', '€ 480,00 geraamd [B1]. ', 'Vorig jaar ook [B7].'),
    ];

    const res = await ask(admin, { question: 'Hoeveel kost het bier?' });

    expect(res.status).toBe(200);
    expect(res.chunks[0]).toMatchObject({ type: 'start' });
    expect(res.conversation).toMatchObject({ title: 'Hoeveel kost het bier?' });
    expect(res.reads).toEqual(['get_budget']);
    expect(res.deltas).toEqual([
      'Voor het bier is ',
      '€ 480,00 geraamd [B1]. ',
      'Vorig jaar ook [B7].',
    ]);
    expect(res.answer).toMatchObject({
      status: 'done',
      content: 'Voor het bier is € 480,00 geraamd [B1]. Vorig jaar ook.',
      sources: [{ ref: 'B1', type: 'budget_entry', id: beerId, eventId, label: 'Bier' }],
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
    const conversationId = first.conversation!.id;

    calls = [];
    script = [() => answer('Graag gedaan.')];
    const second = await ask(admin, { conversationId, question: 'Bedankt' });
    expect(second.answer).toMatchObject({ status: 'done' });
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

    const res = await ask(admin, { question: 'Wat kostte de tent vorig jaar?' });

    expect(sent(calls[0])).toContain('Kerstmarkt 2025');
    expect(sent(calls[1])).toContain('[B1] Uitgave · Tent');
    expect(sent(calls[1])).not.toContain('0470');
    expect(res.answer).toMatchObject({
      status: 'done',
      sources: [{ type: 'budget_entry', id: tentId, eventId: previousId }],
    });
  });

  it('fails with step_limit when she is still reading after 8 steps', async () => {
    script = Array.from({ length: 8 }, () => () => toolCall('get_tasks', {}));

    const res = await ask(admin, { question: 'Wat ontbreekt er nog?' });

    expect(calls).toHaveLength(8);
    expect(res.answer).toMatchObject({
      status: 'failed',
      failureReason: 'step_limit',
      content: '',
    });
  });

  it('fails with step_limit too when she wrote a first sentence before running out', async () => {
    script = [
      () => sayThenToolCall('Ik kijk even in de taken.', 'get_tasks', {}),
      ...Array.from({ length: 7 }, () => () => toolCall('get_tasks', {})),
    ];

    const res = await ask(admin, { question: 'Wat ontbreekt er nog?' });

    expect(calls).toHaveLength(8);
    expect(res.answer).toMatchObject({ status: 'failed', failureReason: 'step_limit' });
  });

  it('keeps the text of two steps apart', async () => {
    script = [
      () => sayThenToolCall('Ik kijk even in de begroting.', 'get_budget', {}),
      () => answer('Het bier is € 480,00 geraamd [B1].'),
    ];

    const res = await ask(admin, { question: 'Hoeveel kost het bier?' });

    expect(res.answer).toMatchObject({
      status: 'done',
      content: 'Ik kijk even in de begroting.\n\nHet bier is € 480,00 geraamd [B1].',
    });
  });

  it('never follows an edition link into another organization', async () => {
    const other = t.client();
    await other.signUp('Olga Other', 'olga@example.com');
    await other.createOrganization('KLJ Merkem');
    const theirs = (
      await other.createEvent({
        name: 'Fuif KLJ',
        startsAt: inDays(-100),
        endsAt: inDays(-100, 23),
      })
    ).id;
    await other.post(`/api/events/${theirs}/budget-entries`, {
      type: 'expense',
      title: 'Geheime DJ',
      estimatedCents: 99900,
    });
    // A link no API would make: the chain must still stop at the organization's edge.
    await t.db.update(event).set({ previousEditionId: theirs }).where(eq(event.id, previousId));
    script = [
      () => toolCall('get_budget', { edition: 'E3' }),
      () => answer('Daar kan ik niet bij.'),
    ];

    await ask(admin, { question: 'Wat deed de editie daarvoor?' });

    expect(sent(calls[0])).not.toContain('Fuif KLJ');
    expect(sent(calls[1])).toContain('Onbekende editie E3');
    expect(sent(calls[1])).not.toContain('Geheime DJ');
  });

  it('names in the activity only the tasks the organizer may see on that edition', async () => {
    const { client: mo, user } = await t.inviteMember(admin, orgId, 'Mo Member', 'mo@example.com');
    // Manager of this edition only; on last year's a member, who sees the unassigned tasks.
    await admin.post(`/api/events/${eventId}/members`, { userId: user.id, role: 'manager' });
    for (const body of [
      { title: 'Kassa tellen', assigneeName: 'Jan' },
      { title: 'Tent opzetten' },
    ]) {
      const res = await admin.post(`/api/events/${previousId}/tasks`, body);
      if (res.status !== 201) throw new Error(`task: ${res.status} ${res.text}`);
    }
    script = [
      () => toolCall('get_activity', { edition: 'E2' }),
      () => answer('Vorig jaar werd er een taak aangemaakt.'),
    ];

    await ask(mo, { question: 'Wat gebeurde er vorig jaar?' });

    expect(sent(calls[1])).toContain('Tent opzetten');
    expect(sent(calls[1])).not.toContain('Kassa tellen');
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

    const { status, answer: refused } = await ask(admin, { question: 'Nog eentje?' });

    expect(status).toBe(200);
    expect(calls).toHaveLength(0);
    expect(refused).toMatchObject({ status: 'failed', failureReason: 'rate_limited' });

    // Asking again while refused doesn't push the limit further out.
    await t.db.delete(milaMessage).where(eq(milaMessage.content, 'Antwoord'));
    script = [() => answer('Ja hoor.')];
    expect((await ask(admin, { question: 'En nu?' })).answer).toMatchObject({ status: 'done' });
  });

  it('lets only one of two questions sent at once through at the 60th turn', async () => {
    const [conversation] = await t.db
      .insert(milaConversation)
      .values({ organizationId: orgId, eventId, userId: await userIdOf(admin), title: 'Veel' })
      .returning();
    await t.db.insert(milaMessage).values(
      Array.from({ length: 59 }, () => ({
        conversationId: conversation!.id,
        organizationId: orgId,
        role: 'assistant' as const,
        content: 'Antwoord',
        status: 'done' as const,
      })),
    );
    script = [() => answer('Ja hoor.')];

    const answers = await Promise.all([
      ask(admin, { question: 'Eén?' }),
      ask(admin, { question: 'Twee?' }),
    ]);

    const statuses = answers.map((res) => res.answer?.status);
    expect(statuses.filter((status) => status === 'done')).toHaveLength(1);
    expect(answers.filter((res) => res.answer?.failureReason === 'rate_limited')).toHaveLength(1);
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

    const res = await ask(admin, { question: 'Hoe staat de begroting ervoor?' });

    expect(calls).toHaveLength(0);
    expect(res.answer).toMatchObject({ status: 'failed', failureReason: 'cap_reached' });
  });

  it('refuses on an archived event, before anything streams', async () => {
    await t.db.update(event).set({ status: 'archived' }).where(eq(event.id, eventId));

    const res = await ask(admin, { question: 'Hallo?' });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ message: 'An archived event cannot be changed' });
  });

  it('refuses her conversations on an archived event too', async () => {
    script = [() => answer('Hallo!')];
    const id = (await ask(admin, { question: 'Hallo' })).conversation!.id;
    await t.db.update(event).set({ status: 'archived' }).where(eq(event.id, eventId));

    const base = `/api/events/${eventId}/ai/chat/conversations`;
    expect((await admin.get(base)).status).toBe(409);
    expect((await admin.get(`${base}/${id}`)).status).toBe(409);
    expect((await admin.delete(`${base}/${id}`)).status).toBe(409);
  });
});

describe('an answer left unfinished', () => {
  it('shows as failed once no turn could still be writing it', async () => {
    const [conversation] = await t.db
      .insert(milaConversation)
      .values({ organizationId: orgId, eventId, userId: await userIdOf(admin), title: 'Crash' })
      .returning();
    const long = new Date(Date.now() - 10 * 60 * 1000);
    await t.db.insert(milaMessage).values([
      {
        conversationId: conversation!.id,
        organizationId: orgId,
        role: 'user',
        content: 'Wat ontbreekt er nog?',
        status: 'done',
        createdAt: long,
      },
      {
        conversationId: conversation!.id,
        organizationId: orgId,
        role: 'assistant',
        content: '',
        status: 'answering',
        createdAt: long,
      },
    ]);

    const detail = await admin.get(
      `/api/events/${eventId}/ai/chat/conversations/${conversation!.id}`,
    );

    expect((detail.body as { messages: unknown[] }).messages.at(-1)).toMatchObject({
      status: 'failed',
      failureReason: 'failed',
    });
  });
});

describe('whose conversation', () => {
  it("is the asker's own: another manager of the event doesn't see it", async () => {
    script = [() => answer('Hallo!')];
    const start = await ask(admin, { question: 'Hallo' });

    const { client: mo, user } = await t.inviteMember(admin, orgId, 'Mo Member', 'mo@example.com');
    await admin.post(`/api/events/${eventId}/members`, { userId: user.id, role: 'manager' });

    const list = await mo.get(`/api/events/${eventId}/ai/chat/conversations`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
    const detail = await mo.get(
      `/api/events/${eventId}/ai/chat/conversations/${start.conversation!.id}`,
    );
    expect(detail.status).toBe(404);
    const continued = await ask(mo, { conversationId: start.conversation!.id, question: 'Ik ook' });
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
    const start = await ask(admin, { question: 'Hallo' });
    const id = start.conversation!.id;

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
