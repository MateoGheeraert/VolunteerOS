import { eq } from 'drizzle-orm';
import type { Job } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiRunWorker } from '../src/ai/runs/ai-run-worker.service.js';
import { AiRunsService } from '../src/ai/runs/ai-runs.service.js';
import { AiSuggestionsRepository } from '../src/ai/suggestions/ai-suggestions.repository.js';
import { aiRun, aiSuggestion, aiUsage, event } from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/**
 * The lifecycle of Mila's runs, shared by every feature: one unfinished run per event and
 * feature, lost runs that stop blocking, and why a run failed.
 */

let t: TestApp;
/** What the scripted model answers; a function so a test can make the call fail. */
let respond: () => unknown = () => ({ tasks: [] });
/** How many model calls were made. */
let calls = 0;

beforeAll(async () => {
  t = await createTestApp({
    respond: () => {
      calls++;
      return respond();
    },
  });
});
afterAll(() => t.close());

let admin: TestClient;
let orgId: string;
let eventId: string;

beforeEach(async () => {
  await t.reset();
  respond = () => ({ tasks: [] });
  calls = 0;
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('Chiro Sint-Jan')).id;
  eventId = (await admin.createEvent()).id;
  // Each test makes its own runs; creating the event queued one.
  await t.clearRuns();
});

const url = (path: string) => `/api/events/${eventId}/ai${path}`;
const MINUTE_MS = 60_000;

/** A run left behind as if the process stopped while it was running. */
async function leftRunning(feature: 'task_drafting' | 'rule_drafting', minutesAgo: number) {
  const createdAt = new Date(Date.now() - minutesAgo * MINUTE_MS);
  const [run] = await t.db
    .insert(aiRun)
    .values({
      organizationId: orgId,
      eventId,
      feature,
      trigger: 'on_demand',
      status: 'running',
      createdAt,
      startedAt: createdAt,
    })
    .returning();
  return run!;
}

describe('drafting runs', () => {
  it('fails a lost drafting run instead of blocking the event forever', async () => {
    const lost = await leftRunning('task_drafting', 31);

    const res = await admin.post(url('/task-drafts'), { text: 'Tent huren' });
    expect(res.status).toBe(200);

    const [after] = await t.db.select().from(aiRun).where(eq(aiRun.id, lost.id));
    expect(after).toMatchObject({ status: 'failed' });
    expect(after!.finishedAt).not.toBeNull();
  });

  it('still refuses a second drafting run while the first one is busy', async () => {
    await leftRunning('task_drafting', 1);
    expect((await admin.post(url('/task-drafts'), { text: 'Tent huren' })).status).toBe(409);
  });

  it('fails a lost rule-drafting run too', async () => {
    respond = () => ({ rules: [] });
    await leftRunning('rule_drafting', 31);
    const res = await admin.post(url('/rule-drafts'), { text: 'Jan niet aan de bar' });
    expect(res.status).toBe(200);
  });
});

const noTaskSuggestions = { tasks: [], questions: [], eventUpdates: [], memories: [] };

async function queued(feature: 'task_suggestions' | 'promotion_plan' = 'task_suggestions') {
  const [run] = await t.db
    .insert(aiRun)
    .values({ organizationId: orgId, eventId, feature, trigger: 'on_demand' })
    .returning();
  return run!;
}

const findRun = async (id: string) => (await t.db.select().from(aiRun).where(eq(aiRun.id, id)))[0]!;

describe('queued runs', () => {
  it('carries out a run once when two workers pick up its job at the same time', async () => {
    respond = () => noTaskSuggestions;
    const run = await queued();
    const worker = t.app.get(AiRunWorker);

    await Promise.all([worker.handle({ runId: run.id }), worker.handle({ runId: run.id })]);

    expect(calls).toBe(1);
    expect(await t.db.select().from(aiUsage).where(eq(aiUsage.runId, run.id))).toHaveLength(1);
    expect(await findRun(run.id)).toMatchObject({ status: 'succeeded' });
  });

  it('leaves a run alone that another worker is already carrying out', async () => {
    respond = () => noTaskSuggestions;
    const run = await queued();
    await t.db.update(aiRun).set({ status: 'running' }).where(eq(aiRun.id, run.id));

    await t.app.get(AiRunWorker).handle({ runId: run.id });

    expect(calls).toBe(0);
    expect(await findRun(run.id)).toMatchObject({ status: 'running' });
  });

  /** The queue's job for a run, on its first attempt or a retry. */
  const jobOf = (runId: string, retryCount: number) =>
    ({ data: { runId }, retryCount }) as Job<{ runId: string }>;
  async function running(startedMinutesAgo: number) {
    const run = await queued();
    const startedAt = new Date(Date.now() - startedMinutesAgo * MINUTE_MS);
    await t.db.update(aiRun).set({ status: 'running', startedAt }).where(eq(aiRun.id, run.id));
    return run;
  }

  // A restart fails the active jobs, so the retry can come within seconds.
  it('takes over a run whose worker stopped, as soon as the queue retries its job', async () => {
    respond = () => noTaskSuggestions;
    const run = await running(0.1);

    await t.app.get(AiRunWorker).handle({ runId: run.id }, jobOf(run.id, 1));

    expect(calls).toBe(1);
    expect(await findRun(run.id)).toMatchObject({ status: 'succeeded' });
  });

  it('does not take over on a first attempt: another worker has the run', async () => {
    const run = await running(4);
    await t.app.get(AiRunWorker).handle({ runId: run.id }, jobOf(run.id, 0));
    expect(calls).toBe(0);
  });

  it('saves nothing when another worker took the run over during the model call', async () => {
    const run = await queued();
    const takenOverAt = new Date(Date.now() + MINUTE_MS);
    respond = async () => {
      await t.db.update(aiRun).set({ startedAt: takenOverAt }).where(eq(aiRun.id, run.id));
      return noTaskSuggestions;
    };

    await t.app.get(AiRunWorker).handle({ runId: run.id }, jobOf(run.id, 0));

    expect(calls).toBe(1);
    // Still the other worker's to finish.
    expect(await findRun(run.id)).toMatchObject({ status: 'running', startedAt: takenOverAt });
  });

  it('leaves a run that was given up on as it is, also when its worker still answers', async () => {
    const run = await queued();
    respond = async () => {
      await t.db
        .update(aiRun)
        .set({ status: 'failed', failureReason: 'failed', finishedAt: new Date() })
        .where(eq(aiRun.id, run.id));
      return noTaskSuggestions;
    };

    await t.app.get(AiRunWorker).handle({ runId: run.id }, jobOf(run.id, 0));

    expect(await findRun(run.id)).toMatchObject({ status: 'failed', failureReason: 'failed' });
  });
});

describe('finishing a run', () => {
  it('forgets an earlier attempt that failed once a retry succeeds', async () => {
    respond = () => noTaskSuggestions;
    const run = await queued();
    await t.db.update(aiRun).set({ error: 'db down' }).where(eq(aiRun.id, run.id));
    await t.app.get(AiRunWorker).handle({ runId: run.id });
    expect(await findRun(run.id)).toMatchObject({ status: 'succeeded', error: null });
  });

  it('saves the result and the success together, so a retry never repeats a finished run', async () => {
    const run = await queued();
    respond = () => ({
      ...noTaskSuggestions,
      tasks: [
        {
          title: 'Tent huren',
          description: null,
          priority: 'high',
          daysBeforeEvent: null,
          dueDate: null,
          labels: [],
          reason: 'Het is buiten.',
          cites: ['E'],
        },
      ],
    });
    vi.spyOn(t.app.get(AiRunsService), 'setStatus').mockRejectedValueOnce(new Error('db down'));

    await t.app.get(AiRunWorker).handle({ runId: run.id });

    expect(calls).toBe(1);
    expect(await findRun(run.id)).toMatchObject({ status: 'failed' });
    expect(await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.eventId, eventId))).toEqual(
      [],
    );
  });
});

describe('lost runs', () => {
  it('are failed without anyone asking, so a page never waits for one', async () => {
    const lost = await leftRunning('task_drafting', 31);
    const busy = await leftRunning('rule_drafting', 29);

    expect(await t.app.get(AiRunsService).failLost()).toBe(1);

    expect(await findRun(lost.id)).toMatchObject({ status: 'failed', failureReason: 'failed' });
    expect(await findRun(busy.id)).toMatchObject({ status: 'running' });
  });

  it('are judged by when they started, not by how long they waited', async () => {
    const run = await leftRunning('task_drafting', 31);
    await t.db.update(aiRun).set({ startedAt: new Date() }).where(eq(aiRun.id, run.id));
    expect(await t.app.get(AiRunsService).failLost()).toBe(0);
  });
});

describe('saving suggestions', () => {
  it("refuses a payload that doesn't match its kind, so it can never break the event's state", async () => {
    const run = await queued();
    const repository = t.app.get(AiSuggestionsRepository);
    const row = {
      organizationId: orgId,
      eventId,
      runId: run.id,
      kind: 'task_suggestion' as const,
      dedupKey: 'task:tent huren',
      title: 'Tent huren',
      explanation: 'Vorig jaar ook.',
      citations: [],
    };

    await expect(
      repository.upsert(t.db, [{ ...row, payload: { title: 'Tent huren', priority: 'urgent' } }]),
    ).rejects.toThrow(/priority/);
    expect(await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.eventId, eventId))).toEqual(
      [],
    );

    const payload = { title: 'Tent huren', description: null, priority: 'high', dueDate: null };
    expect(await repository.upsert(t.db, [{ ...row, payload }])).toBe(1);
    expect((await admin.get(url(''))).status).toBe(200);
  });

  it('replaces a still open one only when the organizer asks for it again, never an accepted one', async () => {
    const run = await queued();
    const repository = t.app.get(AiSuggestionsRepository);
    const row = (priority: 'low' | 'high') => ({
      organizationId: orgId,
      eventId,
      runId: run.id,
      kind: 'task_suggestion' as const,
      dedupKey: 'task:tent huren',
      title: 'Tent huren',
      explanation: 'Vorig jaar ook.',
      citations: [],
      payload: { title: 'Tent huren', description: null, priority, dueDate: null },
    });
    const priority = async () =>
      (await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.eventId, eventId)))[0]!
        .payload as { priority: string };

    await repository.upsert(t.db, [row('low')]);
    // A run of her own leaves the open one as it is…
    expect(await repository.upsert(t.db, [row('high')])).toBe(0);
    expect(await priority()).toMatchObject({ priority: 'low' });
    // …one answering the organizer's request replaces it.
    expect(await repository.upsert(t.db, [row('high')], { refreshPending: true })).toBe(1);
    expect(await priority()).toMatchObject({ priority: 'high' });

    await t.db
      .update(aiSuggestion)
      .set({ status: 'accepted' })
      .where(eq(aiSuggestion.eventId, eventId));
    expect(
      await repository.upsert(t.db, [row('low')], { refreshPending: true, reopenRejected: true }),
    ).toBe(0);
  });
});

describe('why a run failed', () => {
  const failModel = () => {
    respond = () => {
      throw new Error('model down');
    };
  };
  const latestRun = async (feature: string) => {
    const state = (await admin.get(url(''))).body as {
      runs: { feature: string; status: string; failureReason: string | null }[];
    };
    return state.runs.find((run) => run.feature === feature);
  };

  it('says Mila was unavailable when every model failed', async () => {
    failModel();
    const run = await queued();
    await t.app.get(AiRunWorker).handle({ runId: run.id });

    expect(await findRun(run.id)).toMatchObject({ status: 'failed', failureReason: 'unavailable' });
    expect(await latestRun('task_suggestions')).toMatchObject({
      status: 'failed',
      failureReason: 'unavailable',
    });
  });

  it("says the month's budget is used up", async () => {
    const run = await queued();
    await t.db.insert(aiUsage).values({
      organizationId: orgId,
      feature: 'task_suggestions',
      trigger: 'on_demand',
      model: 'openai:gpt-5.4-mini',
      promptVersion: 'test',
      outcome: 'success',
      costMillicents: 1_000_000_000,
    });
    await t.app.get(AiRunWorker).handle({ runId: run.id });

    expect(calls).toBe(0);
    expect(await findRun(run.id)).toMatchObject({ status: 'failed', failureReason: 'cap_reached' });
  });

  it('says the run failed when it could not be done, such as a promotion plan without a Publiek', async () => {
    const run = await queued('promotion_plan');
    await t.app.get(AiRunWorker).handle({ runId: run.id });

    expect(calls).toBe(0);
    expect(await findRun(run.id)).toMatchObject({ status: 'failed', failureReason: 'failed' });
  });

  it('says the run failed when its event is gone', async () => {
    const run = await queued();
    await t.db.update(event).set({ deletedAt: new Date() }).where(eq(event.id, eventId));
    await t.app.get(AiRunWorker).handle({ runId: run.id });

    expect(await findRun(run.id)).toMatchObject({ status: 'failed', failureReason: 'failed' });
  });

  it('has no reason while a run is fine', async () => {
    respond = () => noTaskSuggestions;
    const run = await queued();
    await t.app.get(AiRunWorker).handle({ runId: run.id });
    expect(await findRun(run.id)).toMatchObject({ status: 'succeeded', failureReason: null });
  });

  it('records why a drafting run failed, and says so in the 409', async () => {
    failModel();
    const res = await admin.post(url('/task-drafts'), { text: 'Tent huren' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/^unavailable:/);
    expect(await latestRun('task_drafting')).toMatchObject({
      status: 'failed',
      failureReason: 'unavailable',
    });
  });

  it('fails a lost run with a reason', async () => {
    const lost = await leftRunning('task_drafting', 31);
    await admin.post(url('/task-drafts'), { text: 'Tent huren' });
    expect(await findRun(lost.id)).toMatchObject({ status: 'failed', failureReason: 'failed' });
  });
});
