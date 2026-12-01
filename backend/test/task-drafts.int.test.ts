import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_DRAFT_TASKS } from '../src/ai/task-drafts/task-drafts.plan.js';
import type { TaskDraftOutput } from '../src/ai/task-drafts/task-drafts.output-schema.js';
import { activityLog, aiRun, aiUsage } from '../src/db/schema/index.js';
import { createTestApp, type ModelCall, type TestApp, type TestClient } from './test-app.js';

/**
 * "Help me taken maken" end to end with a scripted model: the organizer's list as tasks to check,
 * and creating the ones they keep.
 */

let t: TestApp;
let respond: () => TaskDraftOutput;
const calls: ModelCall[] = [];
beforeAll(async () => {
  t = await createTestApp({
    respond: (call) => {
      calls.push(call);
      return respond();
    },
  });
});
afterAll(() => t.close());

let admin: TestClient;
let adminId: string;
let orgId: string;
let eventId: string;

const url = (path: string, id = eventId) => `/api/events/${id}/${path}`;

const item = (overrides: Partial<TaskDraftOutput['tasks'][number]> = {}) => ({
  title: 'Tent huren',
  description: null,
  priority: 'medium' as const,
  dueDate: null,
  assigneeRef: null,
  assigneeName: null,
  ...overrides,
});

beforeEach(async () => {
  await t.reset();
  calls.length = 0;
  admin = t.client();
  adminId = (await admin.signUp('Ada Admin', 'ada@example.com')).id;
  orgId = (await admin.createOrganization('Chiro Sint-Jan')).id;
  eventId = (await admin.createEvent()).id;
  await t.clearRuns();
  respond = () => ({
    tasks: [
      item({ dueDate: '2026-12-01', assigneeRef: 'U1' }),
      item({ title: 'Glühwein bestellen', description: '40 liter', assigneeName: 'Bakker Jos' }),
      // Made-up member, impossible date and a repeat: cleaned up or left out.
      item({ title: 'Affiches', dueDate: '2026-02-30', assigneeRef: 'U9' }),
      item({ title: 'tent  huren' }),
    ],
  });
});

interface Draft {
  runId: string;
  tasks: { title: string; duplicateOf: string | null }[];
}
async function draft(text = 'Ada huurt de tent tegen 1 dec\nglühwein (40 l) via bakker Jos') {
  const res = await admin.post(url('ai/task-drafts'), { text });
  if (res.status !== 200) throw new Error(`expected 200, got ${res.status}: ${res.text}`);
  return res.body as Draft;
}
const tasks = async () => (await admin.get(url('tasks'))).body as { title: string }[];

describe('task drafts', () => {
  it('turns the list into tasks to check, and creates nothing yet', async () => {
    expect((await admin.post(url('tasks'), { title: 'Affiches' })).status).toBe(201);

    const result = await draft();
    expect(calls[0]!.prompt).toContain('[U1] Ada Admin');
    expect(calls[0]!.prompt).toContain('Ada huurt de tent tegen 1 dec');
    expect(result.tasks).toMatchObject([
      { title: 'Tent huren', dueDate: '2026-12-01', assigneeUserId: adminId, duplicateOf: null },
      {
        title: 'Glühwein bestellen',
        description: '40 liter',
        assigneeUserId: null,
        assigneeName: 'Bakker Jos',
      },
      { title: 'Affiches', dueDate: null, assigneeUserId: null, duplicateOf: 'Affiches' },
    ]);
    expect((await tasks()).map((row) => row.title)).toEqual(['Affiches']);

    const [run] = await t.db.select().from(aiRun).where(eq(aiRun.id, result.runId));
    expect(run).toMatchObject({
      feature: 'task_drafting',
      status: 'succeeded',
      promptVersion: 'task-drafts@2',
      requestedByUserId: adminId,
    });
    expect(await t.db.select().from(aiUsage).where(eq(aiUsage.runId, result.runId))).toMatchObject([
      { feature: 'task_drafting', outcome: 'success' },
    ]);
  });

  it('creates the tasks that were kept, with the drafting run as their source', async () => {
    const { runId } = await draft();
    const res = await admin.post(url(`ai/task-drafts/${runId}/tasks`), {
      tasks: [
        { title: 'Grote tent huren', dueDate: '2026-12-01', assigneeUserId: adminId },
        { title: 'Glühwein bestellen' },
      ],
    });
    expect(res.status).toBe(204);
    expect((await tasks()).map((row) => row.title).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'Glühwein bestellen',
      'Grote tent huren',
    ]);
    const logged = await t.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.entityType, 'task'), eq(activityLog.action, 'created')));
    expect(logged).toHaveLength(2);
    for (const row of logged) expect(row).toMatchObject({ sourceType: 'ai_run', sourceId: runId });
  });

  it('creates all or none', async () => {
    const { runId } = await draft();
    const res = await admin.post(url(`ai/task-drafts/${runId}/tasks`), {
      tasks: [{ title: 'Tent huren' }, { title: 'Affiches', assigneeUserId: 'nobody' }],
    });
    expect(res.status).toBe(400);
    expect(await tasks()).toEqual([]);
  });

  it('only creates from a finished draft of the same event', async () => {
    const { runId } = await draft();
    const body = { tasks: [{ title: 'Tent huren' }] };
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await admin.post(url(`ai/task-drafts/${unknown}/tasks`), body)).status).toBe(404);

    const other = (await admin.createEvent({ name: 'Quiz' })).id;
    expect((await admin.post(url(`ai/task-drafts/${runId}/tasks`, other), body)).status).toBe(404);

    await t.db
      .update(aiRun)
      .set({ status: 'failed', failureReason: 'failed' })
      .where(eq(aiRun.id, runId));
    expect((await admin.post(url(`ai/task-drafts/${runId}/tasks`), body)).status).toBe(404);
  });

  it('allows the next draft after one that failed', async () => {
    const working = respond;
    respond = () => {
      throw new Error('model down');
    };
    expect((await admin.post(url('ai/task-drafts'), { text: 'Tent' })).status).toBe(409);
    respond = working;
    expect((await draft()).tasks).toHaveLength(3);
  });

  it('never drafts more than can be created at once', async () => {
    respond = () => ({
      tasks: Array.from({ length: MAX_DRAFT_TASKS + 10 }, (_, n) => item({ title: `Taak ${n}` })),
    });
    const result = await draft();
    expect(result.tasks).toHaveLength(MAX_DRAFT_TASKS);
    const res = await admin.post(url(`ai/task-drafts/${result.runId}/tasks`), {
      tasks: result.tasks.map(({ title }) => ({ title })),
    });
    expect(res.status).toBe(204);
  });

  it('is only for those who manage the event', async () => {
    const { client: member } = await t.inviteMember(admin, orgId, 'Mo Member', 'mo@example.com');
    expect((await member.post(url('ai/task-drafts'), { text: 'Tent' })).status).toBe(403);
    const { runId } = await draft();
    const create = await member.post(url(`ai/task-drafts/${runId}/tasks`), {
      tasks: [{ title: 'Tent huren' }],
    });
    expect(create.status).toBe(403);
  });
});
