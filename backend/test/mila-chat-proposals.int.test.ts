import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MilaChatData, MilaMessageDto } from '../src/ai/chat/chat.api-schemas.js';
import { AiRunWorker } from '../src/ai/runs/ai-run-worker.service.js';
import { activityLog, aiRun, aiUsage, milaMessageRun } from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/**
 * Mila acting from the chat (docs/info.md §7.13 "Acting: proposals", card 149): a proposal tool
 * starts the feature's run with the organizer's words, the run's proposals show under her answer,
 * accepting one creates the item through the feature's own route, and the next turn knows what
 * became of them. Another organization reaches none of it.
 */

type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];
type LanguageModelV4StreamPart =
  Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream'] extends ReadableStream<infer P>
    ? P
    : never;
type Step = (call: LanguageModelV4CallOptions) => LanguageModelV4StreamPart[];

/** The chat model's steps for the next question, in order. */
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
const answer = (text: string): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: text },
  { type: 'text-end', id: 't' },
  { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
];

/** What the task-suggestion run answers: one task for the request. */
const TASK_OUTPUT = {
  tasks: [
    {
      title: 'Spaghettisaus koken',
      description: null,
      priority: 'high',
      daysBeforeEvent: 1,
      dueDate: null,
      labels: [],
      reason: 'Daar vroeg je om.',
      cites: ['R'],
    },
  ],
  questions: [],
  eventUpdates: [],
  memories: [],
};

const model = new MockLanguageModelV4({
  doStream: async (options) => {
    calls.push(options);
    const step = script[calls.length - 1];
    if (!step) throw new Error(`No step ${calls.length} scripted`);
    return { stream: simulateReadableStream({ chunks: step(options) }) };
  },
  // The feature's run: one structured call.
  doGenerate: async () => ({
    content: [{ type: 'text', text: JSON.stringify(TASK_OUTPUT) }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage,
    warnings: [],
  }),
});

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

beforeEach(async () => {
  await t.reset();
  script = [];
  calls = [];
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('KSA Torhout')).id;
  eventId = (
    await admin.createEvent({
      name: 'Spaghettiavond',
      startsAt: inDays(25),
      endsAt: inDays(25, 22),
    })
  ).id;
  await t.clearRuns();
});

type Chunk = { type: string; data?: unknown };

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
    conversation: data('conversation')[0],
    reads: data('reading').map((reading) => reading.tool),
    answer: data('answer').at(-1),
  };
}

async function ok<T>(
  promise: PromiseLike<{ status: number; text: string; body: unknown }>,
  status: number,
) {
  const res = await promise;
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${res.text}`);
  return res.body as T;
}

const conversation = (id: string, client = admin) =>
  ok<{ messages: MilaMessageDto[] }>(
    client.get(`/api/events/${eventId}/ai/chat/conversations/${id}`),
    200,
  );

/** Asks for catering tasks; she starts the task-suggestion run. */
async function askForTasks() {
  script = [
    () => toolCall('propose_tasks', { request: 'Taken voor de catering', only: true }),
    () => answer('Ik maak voorstellen voor de catering.'),
  ];
  return ask(admin, { question: 'Maak taken voor de catering.' });
}

async function processRuns() {
  for (const run of await t.db.select().from(aiRun).where(eq(aiRun.eventId, eventId))) {
    if (run.status === 'queued') await t.app.get(AiRunWorker).handle({ runId: run.id });
  }
}

describe('a proposal tool', () => {
  it('starts the feature run with her request, and shows it under her answer', async () => {
    const res = await askForTasks();

    expect(res.status).toBe(200);
    expect(res.reads).toEqual(['propose_tasks']);
    // She was told the run started and not to wait for it.
    expect(sent(calls[1])).toContain('Gestart: voorstellen voor taken.');
    expect(res.answer).toMatchObject({
      status: 'done',
      content: 'Ik maak voorstellen voor de catering.',
      proposals: [{ run: { feature: 'task_suggestions', status: 'queued' }, proposals: [] }],
    });

    const [run] = await t.db.select().from(aiRun).where(eq(aiRun.eventId, eventId));
    expect(run).toMatchObject({
      feature: 'task_suggestions',
      trigger: 'on_demand',
      instruction: 'Taken voor de catering',
      // Task suggestions keep to a request anyway; the flag would only split the busy check.
      onlyRequest: false,
    });
  });

  it('joins a running task run for the same words, whether or not she asked for only that', async () => {
    await askForTasks();
    calls = [];
    script = [
      () => toolCall('propose_tasks', { request: 'Taken voor de catering', only: false }),
      () => answer('Ik ben er al mee bezig.'),
    ];
    await ask(admin, { question: 'Maak taken voor de catering.' });
    expect(sent(calls[1])).toContain('Gestart: voorstellen voor taken.');
    expect(await t.db.select().from(aiRun).where(eq(aiRun.eventId, eventId))).toHaveLength(1);
  });

  it('fills the block in once the run is done; accepting creates the task, the history knows', async () => {
    const first = await askForTasks();
    await processRuns();

    const [, mine] = (await conversation(first.conversation!.id)).messages;
    expect(mine?.proposals).toHaveLength(1);
    const block = mine!.proposals[0]!;
    expect(block.run).toMatchObject({ status: 'succeeded' });
    expect(block.proposals).toMatchObject([
      {
        kind: 'task_suggestion',
        status: 'pending',
        title: 'Spaghettisaus koken',
        citations: [{ type: 'request', label: 'Taken voor de catering' }],
      },
    ]);

    // The run is booked under its own feature, the turn under the chat.
    const booked = await t.db.select().from(aiUsage).where(eq(aiUsage.organizationId, orgId));
    expect(booked.map((row) => row.feature).sort()).toEqual([
      'mila_chat',
      'mila_chat',
      'task_suggestions',
    ]);

    // Accepting in the chat uses the feature's own route.
    const proposal = block.proposals[0]!;
    if (proposal.kind !== 'task_suggestion') throw new Error('not a task');
    await ok(
      admin.post(`/api/events/${eventId}/ai/task-suggestions/accept`, {
        items: [{ suggestionId: proposal.id, task: proposal.payload }],
      }),
      204,
    );
    const tasks = await ok<{ title: string }[]>(admin.get(`/api/events/${eventId}/tasks`), 200);
    expect(tasks.map((task) => task.title)).toEqual(['Spaghettisaus koken']);
    const logged = await t.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.entityType, 'task'), eq(activityLog.sourceType, 'ai_suggestion')));
    expect(logged.map((row) => row.sourceId)).toEqual([proposal.id]);

    const [, after] = (await conversation(first.conversation!.id)).messages;
    expect(after!.proposals[0]!.proposals).toMatchObject([{ status: 'accepted' }]);

    // The next turn tells her what became of them.
    calls = [];
    script = [() => answer('Fijn!')];
    await ask(admin, { conversationId: first.conversation!.id, question: 'Dank je.' });
    expect(sent(calls[0])).toContain('(Voorstellen voor taken: 1: 1 aanvaard)');
  });

  it('finds her busy with another request for the same feature, and links nothing', async () => {
    const first = await askForTasks();

    calls = [];
    script = [
      () => toolCall('propose_tasks', { request: 'Taken voor de afwas', only: true }),
      () => answer('Ik ben nog bezig met je vorige vraag.'),
    ];
    const second = await ask(admin, {
      conversationId: first.conversation!.id,
      question: 'En taken voor de afwas?',
    });

    expect(sent(calls[1])).toContain('Niet gestart: je bent al bezig met een andere vraag');
    expect(second.answer?.proposals).toEqual([]);
    const links = await t.db.select().from(milaMessageRun);
    expect(links).toHaveLength(1);
    expect(await t.db.select().from(aiRun).where(eq(aiRun.eventId, eventId))).toHaveLength(1);
  });

  it('joins the run already busy with the same request', async () => {
    const first = await askForTasks();
    calls = [];
    script = [
      () => toolCall('propose_tasks', { request: 'Taken voor de catering', only: true }),
      () => answer('Daar ben ik al mee bezig.'),
    ];
    const second = await ask(admin, {
      conversationId: first.conversation!.id,
      question: 'Taken voor de catering graag.',
    });

    expect(second.answer?.proposals).toMatchObject([{ run: { feature: 'task_suggestions' } }]);
    expect(await t.db.select().from(aiRun).where(eq(aiRun.eventId, eventId))).toHaveLength(1);
  });
});

describe('another organization', () => {
  it('gets a 404 for the conversation and for accepting its proposals', async () => {
    const first = await askForTasks();
    await processRuns();
    const [, mine] = (await conversation(first.conversation!.id)).messages;
    const proposal = mine!.proposals[0]!.proposals[0]!;
    if (proposal.kind !== 'task_suggestion') throw new Error('not a task');

    const other = t.client();
    await other.signUp('Otto Other', 'otto@example.com');
    await other.createOrganization('Chiro Elders');

    const read = await other.get(
      `/api/events/${eventId}/ai/chat/conversations/${first.conversation!.id}`,
    );
    expect(read.status).toBe(404);
    const accept = await other.post(`/api/events/${eventId}/ai/task-suggestions/accept`, {
      items: [{ suggestionId: proposal.id, task: proposal.payload }],
    });
    expect(accept.status).toBe(404);
  });
});
