import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MilaChatData, MilaMessageDto } from '../src/ai/chat/chat.api-schemas.js';
import { activityLog, aiSuggestion } from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/**
 * Mila's changes to single items from the chat (docs/info.md §7.13 "Changing items", card 152):
 * she proposes them inside the turn, they show under her answer and not on the item's page,
 * accepting one changes the item through its own service, a proposal whose item moved on is closed
 * as outdated without writing, and another organization reaches none of it.
 */

type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];
type LanguageModelV4StreamPart =
  Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream'] extends ReadableStream<infer P>
    ? P
    : never;
type Step = (call: LanguageModelV4CallOptions) => LanguageModelV4StreamPart[];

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

const model = new MockLanguageModelV4({
  doStream: async (options) => {
    calls.push(options);
    const step = script[calls.length - 1];
    if (!step) throw new Error(`No step ${calls.length} scripted`);
    return { stream: simulateReadableStream({ chunks: step(options) }) };
  },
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
let taskId: string;
let entryId: string;

async function ok<T>(
  promise: PromiseLike<{ status: number; text: string; body: unknown }>,
  status: number,
) {
  const res = await promise;
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${res.text}`);
  return res.body as T;
}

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
  taskId = (
    await ok<{ id: string }>(
      admin.post(`/api/events/${eventId}/tasks`, { title: 'Tent huren', dueDate: '2030-01-10' }),
      201,
    )
  ).id;
  entryId = (
    await ok<{ id: string }>(
      admin.post(`/api/events/${eventId}/budget-entries`, {
        type: 'expense',
        title: 'Tent',
        estimatedCents: 80000,
      }),
      201,
    )
  ).id;
});

type Chunk = { type: string; data?: unknown };

async function ask(question: string) {
  const res = await admin.post(`/api/events/${eventId}/ai/chat`, { question });
  const chunks = res.text
    .split('\n')
    .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map((line) => JSON.parse(line.slice('data: '.length)) as Chunk);
  const data = <K extends keyof MilaChatData>(name: K) =>
    chunks.filter((c) => c.type === `data-${name}`).map((c) => c.data as MilaChatData[K]);
  return {
    status: res.status,
    conversation: data('conversation')[0],
    answer: data('answer').at(-1),
  };
}

/** She reads the tasks and the budget, then proposes the given changes. */
async function proposeChanges(changes: object[]) {
  script = [
    () => toolCall('get_tasks', {}),
    () => toolCall('get_budget', {}),
    () => toolCall('propose_changes', { changes }),
    () => answer('Ik heb het klaargezet.'),
  ];
  const res = await ask('Pas het aan.');
  const detail = await ok<{ messages: MilaMessageDto[] }>(
    admin.get(`/api/events/${eventId}/ai/chat/conversations/${res.conversation!.id}`),
    200,
  );
  const block = detail.messages[1]!.proposals[0]!;
  return { res, block };
}

/** The task as the task list shows it now. */
async function currentTask() {
  const tasks = await ok<{ id: string; dueDate: string | null }[]>(
    admin.get(`/api/events/${eventId}/tasks`),
    200,
  );
  return tasks.find((task) => task.id === taskId)!;
}

const accept = (suggestionId: string, client = admin) =>
  client.post(`/api/events/${eventId}/ai/changes/${suggestionId}/accept`, {});

describe('propose_changes', () => {
  it('proposes a change under her answer, keeping the old value, and not on the page', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: 'Je vroeg het.' },
    ]);

    expect(sent(calls[3])).toContain('✓ Voorgesteld: Tent huren: deadline');
    expect(block.run).toMatchObject({ feature: 'mila_chat', status: 'succeeded' });
    expect(block.proposals).toMatchObject([
      {
        kind: 'item_change',
        status: 'pending',
        title: 'Tent huren: deadline',
        explanation: 'Je vroeg het.',
        payload: {
          op: 'update',
          itemType: 'task',
          itemId: taskId,
          changes: [
            {
              field: 'dueDate',
              from: '2030-01-10',
              to: '2030-01-17',
              fromText: 'do 10 jan 2030',
              toText: 'do 17 jan 2030',
            },
          ],
        },
      },
    ]);
    // Nothing changed yet, and the task page shows no proposal.
    const task = await currentTask();
    expect(task.dueDate).toBe('2030-01-10');
    const state = await ok<{ suggestions: unknown[] }>(admin.get(`/api/events/${eventId}/ai`), 200);
    expect(state.suggestions).toEqual([]);
  });

  it('tells her what she could not propose, and proposes nothing for it', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { createdBy: 'x' }, reason: '' },
      { action: 'update', item: 'T9', fields: { title: 'Iets' }, reason: '' },
      { action: 'delete', item: 'E1', reason: '' },
      { action: 'update', item: 'B1', fields: { estimated: '1.200' }, reason: 'Duurder.' },
    ]);
    const told = sent(calls[3]);
    expect(told).toContain('kun je bij een taak niet aanpassen');
    expect(told).toContain('T9: onbekende ref');
    expect(told).toContain('een event kun je niet verwijderen');
    expect(block.proposals.map((p) => p.title)).toEqual(['Tent: geraamd']);
    // "1.200" is twelve hundred euros, as a Fleming writes it.
    expect(block.proposals[0]?.payload).toMatchObject({
      changes: [{ field: 'estimated', from: 80000, to: 120000, toText: '€ 1.200,00' }],
    });
  });

  it('refuses a time that does not exist, and still proposes the rest', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
      { action: 'update', item: 'E1', fields: { startsAt: '2030-01-10 25:00' }, reason: '' },
      { action: 'update', item: 'T1', fields: { dueDate: '2030-02-30' }, reason: '' },
    ]);
    const told = sent(calls[3]);
    expect(told).toContain('✓ Voorgesteld: Tent huren: deadline');
    expect(told).toContain('E1: startsAt: geen geldig tijdstip');
    expect(told).toContain('T1: dueDate: geen geldige dag');
    expect(told).not.toContain('Er ging iets mis');
    expect(block.proposals.map((p) => p.title)).toEqual(['Tent huren: deadline']);
  });

  it('leaves a label that was taken off out of the old value', async () => {
    const bar = await ok<{ id: string }>(
      admin.post(`/api/events/${eventId}/labels`, { name: 'Bar', color: 'blue' }),
      201,
    );
    for (const item of [`tasks/${taskId}`, `budget-entries/${entryId}`]) {
      await ok(admin.patch(`/api/events/${eventId}/${item}`, { labelIds: [bar.id] }), 200);
      await ok(admin.patch(`/api/events/${eventId}/${item}`, { labelIds: [] }), 200);
    }

    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { labelIds: ['Bar'] }, reason: '' },
      { action: 'update', item: 'B1', fields: { labelIds: ['Bar'] }, reason: '' },
    ]);

    expect(block.proposals.map((p) => p.payload)).toMatchObject([
      { itemId: taskId, changes: [{ field: 'labelIds', from: [], to: [bar.id] }] },
      { itemId: entryId, changes: [{ field: 'labelIds', from: [], to: [bar.id] }] },
    ]);
    expect(await ok(accept(block.proposals[0]!.id), 200)).toEqual({ outcome: 'applied' });
  });

  it('counts only the items that still carry a label she removes', async () => {
    const bar = await ok<{ id: string }>(
      admin.post(`/api/events/${eventId}/labels`, { name: 'Bar', color: 'blue' }),
      201,
    );
    for (const item of [`tasks/${taskId}`, `budget-entries/${entryId}`]) {
      await ok(admin.patch(`/api/events/${eventId}/${item}`, { labelIds: [bar.id] }), 200);
    }
    // Taken off the budget line again: only the task still has it.
    await ok(
      admin.patch(`/api/events/${eventId}/budget-entries/${entryId}`, { labelIds: [] }),
      200,
    );

    const { block } = await proposeChanges([
      { action: 'delete', item: 'K1', reason: 'Je vroeg het.' },
    ]);

    expect(block.proposals.map((p) => p.payload)).toMatchObject([
      { op: 'delete', itemId: bar.id, notes: ['1 item verliest dit label'] },
    ]);
  });

  it('keeps one proposal when she asks for the same change twice in one answer', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: 'Nog eens.' },
    ]);
    expect(block.proposals).toHaveLength(1);
  });

  it('renames a file that hangs on a task, as get_files lists it', async () => {
    const created = await ok<{ id: string }>(
      admin.post(`/api/events/${eventId}/uploads`, {
        name: 'Offerte tent.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
        taskId,
      }),
      201,
    );
    t.files.put(`orgs/${orgId}/uploads/${created.id}`);
    await ok(admin.post(`/api/events/${eventId}/uploads/${created.id}/confirm`), 200);
    script = [
      () => toolCall('get_files', {}),
      () =>
        toolCall('propose_changes', {
          changes: [
            { action: 'update', item: 'F1', fields: { name: 'Offerte Peeters.pdf' }, reason: '' },
          ],
        }),
      () => answer('Klaar.'),
    ];
    await ask('Hernoem de offerte.');
    expect(sent(calls[2])).toContain('✓ Voorgesteld: Offerte tent.pdf: naam');
  });
});

describe('accepting a change', () => {
  it('changes the item through its own service, logged with the proposal as source', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
    ]);
    const proposal = block.proposals[0]!;

    expect(await ok(accept(proposal.id), 200)).toEqual({ outcome: 'applied' });

    const task = await currentTask();
    expect(task.dueDate).toBe('2030-01-17');
    const [logged] = await t.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.entityId, taskId), eq(activityLog.action, 'updated')));
    expect(logged).toMatchObject({ sourceType: 'ai_suggestion', sourceId: proposal.id });
    // Decided once.
    expect((await accept(proposal.id)).status).toBe(409);
  });

  it('closes it as outdated, writing nothing, when the field changed in the meantime', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
    ]);
    await ok(admin.patch(`/api/events/${eventId}/tasks/${taskId}`, { dueDate: '2030-01-12' }), 200);

    expect(await ok(accept(block.proposals[0]!.id), 200)).toEqual({ outcome: 'outdated' });

    const task = await currentTask();
    expect(task.dueDate).toBe('2030-01-12');
    const [row] = await t.db
      .select()
      .from(aiSuggestion)
      .where(eq(aiSuggestion.id, block.proposals[0]!.id));
    expect(row).toMatchObject({ status: 'dismissed_stale', payload: { outdated: ['Deadline'] } });
  });

  it('applies it when only another field changed', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
    ]);
    await ok(admin.patch(`/api/events/${eventId}/tasks/${taskId}`, { priority: 'high' }), 200);
    expect(await ok(accept(block.proposals[0]!.id), 200)).toEqual({ outcome: 'applied' });
  });

  it('removes a budget line, and closes the other changes to it', async () => {
    const { block } = await proposeChanges([
      { action: 'delete', item: 'B1', reason: 'Je vroeg het.' },
      { action: 'update', item: 'B1', fields: { title: 'Grote tent' }, reason: '' },
    ]);
    const [removal, rename] = block.proposals;
    expect(removal).toMatchObject({
      title: 'Begrotingslijn Tent verwijderen',
      payload: { op: 'delete', itemId: entryId },
    });

    expect(await ok(accept(removal!.id), 200)).toEqual({ outcome: 'applied' });

    const entries = await ok<unknown[]>(admin.get(`/api/events/${eventId}/budget-entries`), 200);
    expect(entries).toEqual([]);
    const [other] = await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.id, rename!.id));
    expect(other?.status).toBe('dismissed_stale');
  });

  it('adds a supplier for the whole organization', async () => {
    const { block } = await proposeChanges([
      {
        action: 'create',
        type: 'supplier',
        fields: { name: 'Tentverhuur Peeters', category: 'tents_and_furniture' },
        reason: '',
      },
    ]);
    expect(block.proposals[0]).toMatchObject({
      title: 'Nieuwe leverancier: Tentverhuur Peeters',
      payload: { op: 'create', notes: ['Geldt voor alle events'] },
    });

    expect(await ok(accept(block.proposals[0]!.id), 200)).toEqual({ outcome: 'applied' });

    const suppliers = await ok<{ name: string }[]>(admin.get('/api/suppliers'), 200);
    expect(suppliers.map((s) => s.name)).toContain('Tentverhuur Peeters');
  });

  it('applies one of two competing changes and closes the other as outdated', async () => {
    const first = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
    ]);
    script = [];
    calls = [];
    const second = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-20' }, reason: '' },
    ]);

    // At the same moment: the task's row is locked, so the second sees the first's deadline.
    const outcomes = await Promise.all([
      ok<{ outcome: string }>(accept(first.block.proposals[0]!.id), 200),
      ok<{ outcome: string }>(accept(second.block.proposals[0]!.id), 200),
    ]);
    expect(outcomes.map((o) => o.outcome).sort()).toEqual(['applied', 'outdated']);
    const task = await currentTask();
    const applied = outcomes[0]!.outcome === 'applied' ? '2030-01-17' : '2030-01-20';
    expect(task.dueDate).toBe(applied);
  });

  it('closes it as outdated, with no fields, when the item is gone', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
    ]);
    await ok(admin.delete(`/api/events/${eventId}/tasks/${taskId}`), 204);

    expect(await ok(accept(block.proposals[0]!.id), 200)).toEqual({ outcome: 'outdated' });
    const [row] = await t.db
      .select()
      .from(aiSuggestion)
      .where(eq(aiSuggestion.id, block.proposals[0]!.id));
    expect(row).toMatchObject({ status: 'dismissed_stale', payload: { outdated: [] } });
  });

  it('is a 404 for another organization', async () => {
    const { block } = await proposeChanges([
      { action: 'update', item: 'T1', fields: { dueDate: '2030-01-17' }, reason: '' },
    ]);
    const other = t.client();
    await other.signUp('Bert Buiten', 'bert@example.com');
    await other.createOrganization('Chiro Elders');

    expect((await accept(block.proposals[0]!.id, other)).status).toBe(404);
  });
});
