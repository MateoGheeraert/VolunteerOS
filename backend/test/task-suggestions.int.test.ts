import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiRunWorker } from '../src/ai/runs/ai-run-worker.service.js';
import type { TaskSuggestionOutput } from '../src/ai/task-suggestions/task-suggestions.output-schema.js';
import { MAX_OPEN_TASKS } from '../src/ai/task-suggestions/task-suggestions.plan.js';
import {
  activityLog,
  aiMemory,
  aiRun,
  aiSuggestion,
  event,
  type AiTrigger,
} from '../src/db/schema/index.js';
import { createTestApp, type ModelCall, type TestApp, type TestClient } from './test-app.js';

/**
 * "Zoek ontbrekende taken" end to end with a scripted model: the run, its suggestions and
 * questions in the API, accepting, answering and rejecting, and what a later run does with it.
 */

let t: TestApp;
/** What the scripted model answers; each test sets it before running. */
let output: TaskSuggestionOutput;
/** What happens while the model is busy. */
let meanwhile: () => Promise<unknown>;
const calls: ModelCall[] = [];
beforeAll(async () => {
  t = await createTestApp({
    respond: async (call) => {
      calls.push(call);
      await meanwhile();
      return output;
    },
  });
});
afterAll(() => t.close());

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number, hours = 0) =>
  new Date(Date.now() + days * DAY_MS + hours * 60 * 60 * 1000).toISOString();

let admin: TestClient;
let orgId: string;
let eventId: string;
let previousId: string;

const url = (path: string, id = eventId) => `/api/events/${id}/${path}`;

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
  calls.length = 0;
  meanwhile = async () => {};
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('Chiro Sint-Jan')).id;
  previousId = (
    await admin.createEvent({
      name: 'Kerstmarkt 2025',
      startsAt: inDays(-340),
      endsAt: inDays(-340, 8),
    })
  ).id;
  await ok(admin.post(url('tasks', previousId), { title: 'Tent huren' }), 201);
  eventId = (
    await admin.createEvent({
      name: 'Kerstmarkt 2026',
      startsAt: inDays(40),
      endsAt: inDays(40, 8),
      previousEditionId: previousId,
    })
  ).id;
  // Each test makes its own runs; creating the events queued some.
  await t.clearRuns();
  output = {
    tasks: [
      {
        title: 'Tent huren',
        description: 'Zelfde verhuurder als vorig jaar.',
        priority: 'high',
        daysBeforeEvent: 21,
        dueDate: null,
        labels: [],
        reason: 'Vorig jaar had je er ook een.',
        cites: ['P1'],
      },
      {
        title: 'Affiches ophangen',
        description: null,
        priority: 'medium',
        daysBeforeEvent: null,
        dueDate: null,
        labels: [],
        reason: 'Hoort bij een markt.',
        cites: ['E'],
      },
      // A reference that was never sent: dropped by the planner.
      {
        title: 'Vuurwerk regelen',
        description: null,
        priority: 'low',
        daysBeforeEvent: null,
        dueDate: null,
        labels: [],
        reason: 'Leuk.',
        cites: ['P9'],
      },
    ],
    questions: [
      {
        question: 'Waar gaat het door?',
        options: ['Kerkplein'],
        eventField: 'location',
        reason: 'Dan weet ik wat er nodig is.',
      },
      {
        question: 'Wie levert de glühwein?',
        options: [],
        eventField: null,
        reason: 'Voor de bestelling.',
      },
    ],
    eventUpdates: [
      { field: 'expectedAttendance', value: '800', reason: 'Zoals vorig jaar.', cites: ['P'] },
    ],
    memories: [
      {
        content: 'De tent komt van Verhuur Peeters.',
        scope: 'organization',
        confidence: 'high',
        cites: ['P1'],
      },
    ],
  };
});

/** Processes a run as the queue would. */
async function runMila(trigger: AiTrigger = 'on_demand') {
  const [run] = await t.db
    .insert(aiRun)
    .values({ organizationId: orgId, eventId, feature: 'task_suggestions', trigger })
    .returning();
  await t.app.get(AiRunWorker).handle({ runId: run!.id });
  const [done] = await t.db.select().from(aiRun).where(eq(aiRun.id, run!.id));
  expect(done!.error).toBeNull();
  return done!;
}

interface Suggestion {
  id: string;
  kind: string;
  title: string;
  payload: Record<string, unknown>;
  citations: { type: string; label: string }[];
}
const suggestions = async (kind: string) =>
  (await ok<{ suggestions: Suggestion[] }>(admin.get(url('ai')), 200)).suggestions.filter(
    (s) => s.kind === kind,
  );
const tasks = () => ok<{ title: string }[]>(admin.get(url('tasks')), 200);
const byName = (a: string, b: string) => a.localeCompare(b);

describe('task suggestions', () => {
  it('queues one run when asked, and none twice', async () => {
    const first = await ok<{ id: string }>(admin.post(url('ai/task-suggestions')), 202);
    expect(first).toMatchObject({ feature: 'task_suggestions', status: 'queued' });
    const again = await ok<{ id: string }>(admin.post(url('ai/task-suggestions')), 202);
    expect(again.id).toBe(first.id);
  });

  it('proposes what is missing from the records it read, and keeps what it learned', async () => {
    const run = await runMila();
    expect(run).toMatchObject({ status: 'succeeded', promptVersion: 'task-suggestions@3' });
    expect(calls[0]!.prompt).toContain('[P1] Tent huren');

    const open = await suggestions('task_suggestion');
    expect(open.map((s) => s.title).toSorted(byName)).toEqual(['Affiches ophangen', 'Tent huren']);
    expect(open.find((s) => s.title === 'Tent huren')).toMatchObject({
      payload: {
        priority: 'high',
        description: 'Zelfde verhuurder als vorig jaar.',
        dueDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      citations: [{ type: 'task', label: 'Tent huren' }],
    });
    expect(open.find((s) => s.title === 'Affiches ophangen')!.payload.dueDate).toBeNull();
    expect(await suggestions('question')).toHaveLength(2);
    expect(await suggestions('update_event')).toMatchObject([
      { payload: { field: 'expectedAttendance', value: '800' } },
    ]);
    expect(await t.db.select().from(aiMemory)).toMatchObject([
      { eventId: null, content: 'De tent komt van Verhuur Peeters.', source: 'inference' },
    ]);
  });

  it('creates the accepted tasks as edited, with the suggestion as their source', async () => {
    await runMila();
    const open = await suggestions('task_suggestion');
    await ok(
      admin.post(url('ai/task-suggestions/accept'), {
        items: open.map((s) => ({
          suggestionId: s.id,
          task: { title: `${s.title}!`, priority: 'low' },
        })),
      }),
      204,
    );
    expect((await tasks()).map((row) => row.title).toSorted(byName)).toEqual([
      'Affiches ophangen!',
      'Tent huren!',
    ]);
    const logged = await t.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.entityType, 'task'), eq(activityLog.sourceType, 'ai_suggestion')));
    expect(new Set(logged.map((row) => row.sourceId))).toEqual(new Set(open.map((s) => s.id)));
    expect(await suggestions('task_suggestion')).toEqual([]);

    // Decided once: a second accept is a conflict and creates nothing.
    const again = await admin.post(url('ai/task-suggestions/accept'), {
      items: [{ suggestionId: open[0]!.id, task: { title: 'Nog eens' } }],
    });
    expect(again.status).toBe(409);
    expect(await tasks()).toHaveLength(2);
  });

  it('accepts all or none', async () => {
    await runMila();
    const [first] = await suggestions('task_suggestion');
    const res = await admin.post(url('ai/task-suggestions/accept'), {
      items: [
        { suggestionId: first!.id, task: { title: 'Tent huren' } },
        { suggestionId: '00000000-0000-4000-8000-000000000000', task: { title: 'Onbekend' } },
      ],
    });
    expect(res.status).toBe(404);
    expect(await tasks()).toEqual([]);
    expect(await suggestions('task_suggestion')).toHaveLength(2);
  });

  it('only accepts suggestions of its own kind', async () => {
    await runMila();
    const [question] = await suggestions('question');
    const res = await admin.post(url('ai/task-suggestions/accept'), {
      items: [{ suggestionId: question!.id, task: { title: 'Tent huren' } }],
    });
    expect(res.status).toBe(404);
  });

  it('never brings back a rejected suggestion, and closes one whose task was made by hand', async () => {
    await runMila();
    const open = await suggestions('task_suggestion');
    const affiches = open.find((s) => s.title === 'Affiches ophangen')!;
    await ok(admin.post(url(`ai/suggestions/${affiches.id}/reject`)), 204);
    await ok(admin.post(url('tasks'), { title: 'tent  huren' }), 201);

    await runMila();
    expect(await suggestions('task_suggestion')).toEqual([]);
    const rows = await t.db
      .select()
      .from(aiSuggestion)
      .where(and(eq(aiSuggestion.eventId, eventId), eq(aiSuggestion.kind, 'task_suggestion')));
    expect(new Map(rows.map((row) => [row.title, row.status]))).toEqual(
      new Map([
        ['Affiches ophangen', 'rejected'],
        ['Tent huren', 'dismissed_stale'],
      ]),
    );
  });

  it('looks again when a question was answered while she was busy: she could not know it', async () => {
    await runMila();
    const [question] = await suggestions('question');
    meanwhile = () =>
      ok(admin.post(url(`ai/suggestions/${question!.id}/answer`), { text: 'Kerkplein' }), 204);
    await runMila();

    const runs = await t.db.select().from(aiRun).where(eq(aiRun.status, 'queued'));
    expect(runs).toMatchObject([{ feature: 'task_suggestions', trigger: 'question_answered' }]);
    // And only once: nothing was answered during the next one.
    meanwhile = async () => {};
    await t.app.get(AiRunWorker).handle({ runId: runs[0]!.id });
    expect(await t.db.select().from(aiRun).where(eq(aiRun.status, 'queued'))).toEqual([]);
  });

  it('fills in the event from an answer that fits, remembers any other, and looks again', async () => {
    await runMila();
    const open = await suggestions('question');
    const where = open.find((s) => s.title === 'Waar gaat het door?')!;
    const who = open.find((s) => s.title === 'Wie levert de glühwein?')!;
    await ok(admin.post(url(`ai/suggestions/${where.id}/answer`), { text: 'Kerkplein' }), 204);
    await ok(admin.post(url(`ai/suggestions/${who.id}/answer`), { text: 'Peeters' }), 204);

    const [row] = await t.db.select().from(event).where(eq(event.id, eventId));
    expect(row!.location).toBe('Kerkplein');
    expect(await t.db.select().from(aiMemory).where(eq(aiMemory.eventId, eventId))).toMatchObject([
      { content: 'Wie levert de glühwein? Peeters', source: 'organizer_answer' },
    ]);
    expect(
      await t.db
        .select()
        .from(aiRun)
        .where(and(eq(aiRun.eventId, eventId), eq(aiRun.status, 'queued'))),
    ).toMatchObject([{ feature: 'task_suggestions', trigger: 'question_answered' }]);
  });

  it('fills in an accepted event value, as edited', async () => {
    await runMila();
    const [update] = await suggestions('update_event');
    const accept = url(`ai/suggestions/${update!.id}/accept-update`);
    expect((await admin.post(accept, { value: 'veel' })).status).toBe(400);
    await ok(admin.post(accept, { value: '750' }), 204);
    const [row] = await t.db.select().from(event).where(eq(event.id, eventId));
    expect(row!.expectedAttendance).toBe(750);
    expect(await suggestions('update_event')).toEqual([]);
  });

  it('takes the previous edition’s memories along, only on the event’s first run', async () => {
    await t.db.insert(aiMemory).values({
      organizationId: orgId,
      eventId: previousId,
      content: 'Parking op het voetbalveld.',
      source: 'organizer_answer',
      confidence: 'high',
      citations: [],
    });
    const copied = () => t.db.select().from(aiMemory).where(eq(aiMemory.eventId, eventId));
    await runMila('on_demand');
    expect(await copied()).toEqual([]);
    await runMila('event_created');
    expect(await copied()).toMatchObject([{ content: 'Parking op het voetbalveld.' }]);
    expect(calls.at(-1)!.prompt).toContain('Parking op het voetbalveld.');
  });

  it('can always accept everything that is open at once, however often she looked', async () => {
    for (let round = 0; round < 4; round++) {
      output = {
        questions: [],
        eventUpdates: [],
        memories: [],
        tasks: Array.from({ length: 20 }, (_, index) => ({
          title: `Taak ${round}-${index}`,
          description: null,
          priority: 'medium' as const,
          daysBeforeEvent: null,
          dueDate: null,
          labels: [],
          reason: 'Nodig.',
          cites: ['E'],
        })),
      };
      await runMila();
    }
    const open = await suggestions('task_suggestion');
    expect(open).toHaveLength(MAX_OPEN_TASKS);
    const suggestionIds = open.map((s) => s.id);
    await ok(admin.post(url('ai/suggestions/seen'), { suggestionIds }), 204);
    await ok(
      admin.post(url('ai/task-suggestions/accept'), {
        items: open.map((s) => ({ suggestionId: s.id, task: s.payload })),
      }),
      204,
    );
    expect(await tasks()).toHaveLength(MAX_OPEN_TASKS);
  });

  it('is only for those who manage the event', async () => {
    const { client: member } = await t.inviteMember(admin, orgId, 'Mo Member', 'mo@example.com');
    expect((await member.post(url('ai/task-suggestions'))).status).toBe(403);
    const accept = await member.post(url('ai/task-suggestions/accept'), {
      items: [
        { suggestionId: '00000000-0000-4000-8000-000000000000', task: { title: 'Tent huren' } },
      ],
    });
    expect(accept.status).toBe(403);
  });
});
