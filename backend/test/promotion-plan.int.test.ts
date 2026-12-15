import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PromotionPlanOutput } from '../src/ai/promotion-plan/promotion-plan.output-schema.js';
import { MAX_PROMO_ACTIONS } from '../src/ai/promotion-plan/promotion-plan.plan.js';
import { AiRunWorker } from '../src/ai/runs/ai-run-worker.service.js';
import { aiRun, event, label } from '../src/db/schema/index.js';
import { createTestApp, type ModelCall, type TestApp, type TestClient } from './test-app.js';

/**
 * Mila's promotion plan end to end with a scripted model: the run, the state of the Promotie tab,
 * accepting several actions at once, and what comes back in a next plan.
 */

let t: TestApp;
/** The actions the scripted model proposes, from the prompt it got. */
let plan: (prompt: string) => PromotionPlanOutput['actions'];
const calls: ModelCall[] = [];
beforeAll(async () => {
  t = await createTestApp({
    respond: (call) => {
      calls.push(call);
      return { actions: plan(call.prompt) };
    },
  });
});
afterAll(() => t.close());

const DAY_MS = 24 * 60 * 60 * 1000;
const start = new Date(Date.now() + 60 * DAY_MS);

let admin: TestClient;
let orgId: string;
let eventId: string;
const url = (path: string) => `/api/events/${eventId}/${path}`;

const POSTERS = 'Affiches in lokale winkels en cafés';
const UIT = 'UiTinVlaanderen';
/** The reference a catalogue action has in this prompt, or undefined when it isn't in there. */
const refOf = (prompt: string, title: string) =>
  new RegExp(`\\[(C\\d+)\\] [^|]*${title}`).exec(prompt)?.[1];

const action = (title: string, cites: string[]): PromotionPlanOutput['actions'][number] => ({
  title,
  type: 'offline',
  audience: 'buurtbewoners',
  weeksBefore: 3,
  estimatedCostEuros: 0,
  effort: 'low',
  why: 'Werkt goed in de buurt.',
  howTo: '1. Doen.',
  cites,
});

/** Both actions, as far as the prompt lists them. */
const bothActions = (prompt: string, extra: string[] = []) =>
  [POSTERS, UIT].flatMap((title) => {
    const ref = refOf(prompt, title);
    return ref ? [action(title, [ref, ...extra])] : [];
  });

beforeEach(async () => {
  await t.reset();
  calls.length = 0;
  plan = (prompt) => bothActions(prompt);
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('KLJ Merkem')).id;
  eventId = (
    await admin.createEvent({
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 9 * 3600_000).toISOString(),
      expectedAttendance: 800,
    })
  ).id;
  await t.clearRuns();
  const audience = await admin.put(url('promotion/audience'), {
    audiences: ['families', 'neighbours'],
    description: null,
    ageMin: null,
    ageMax: null,
    region: 'Gent',
    entryPriceCents: 0,
    pitch: 'De kerstman komt langs',
    promotionBudgetCents: 30000,
  });
  if (audience.status !== 200) throw new Error(audience.text);
});

async function runPlan(instruction: string | null = null) {
  const [run] = await t.db
    .insert(aiRun)
    .values({
      organizationId: orgId,
      eventId,
      feature: 'promotion_plan',
      trigger: 'on_demand',
      instruction,
    })
    .returning();
  await t.app.get(AiRunWorker).handle({ runId: run!.id });
  const [done] = await t.db.select().from(aiRun).where(eq(aiRun.id, run!.id));
  expect(done!.error).toBeNull();
  return done!;
}

const state = async () => (await admin.get(url('promotion'))).body;
const open = async () =>
  (await state()).mila.suggestions as { id: string; title: string; payload: { dueDate: string } }[];
const titles = async () =>
  (await open()).map((s) => s.title).toSorted((a, b) => a.localeCompare(b));
const decide = async (title: string, how: 'reject' | 'accept') => {
  const { id } = (await open()).find((s) => s.title === title)!;
  const res =
    how === 'reject'
      ? await admin.post(url(`ai/suggestions/${id}/reject`))
      : await admin.post(url('ai/promotion-plan/accept'), {
          items: [{ suggestionId: id, task: { title }, addBudgetLine: false }],
        });
  expect(res.status).toBe(204);
};

describe('promotion plan runs', () => {
  it('asks and shows the run in the shape every feature uses, with the instruction', async () => {
    const asked = await admin.post(url('ai/promotion-plan'), { instruction: 'geen drukwerk' });
    expect(asked.status).toBe(202);
    const run = {
      id: asked.body.id,
      feature: 'promotion_plan',
      trigger: 'on_demand',
      status: 'queued',
      failureReason: null,
      dropped: [],
      createdAt: expect.any(String),
      finishedAt: null,
    };
    expect(asked.body).toEqual(run);
    expect((await state()).mila.run).toEqual({ ...run, instruction: 'geen drukwerk' });
    expect((await admin.get(url('overview'))).body.mila).toMatchObject({
      makingPromotionPlan: true,
    });
  });

  it('proposes actions, and a new plan replaces the open ones', async () => {
    expect(await runPlan()).toMatchObject({
      status: 'succeeded',
      promptVersion: 'promotion-plan@2',
    });
    expect(await titles()).toEqual([POSTERS, UIT]);
    expect((await state()).mila.run).toMatchObject({ status: 'succeeded', instruction: null });

    plan = (prompt) => bothActions(prompt).slice(1);
    await runPlan();
    expect(await titles()).toEqual([UIT]);
  });

  it('accepts several actions at once, with one Promotie label', async () => {
    await runPlan();
    const items = (await open()).map((s) => ({
      suggestionId: s.id,
      task: { title: s.title, dueDate: s.payload.dueDate },
      addBudgetLine: true,
    }));
    const res = await admin.post(url('ai/promotion-plan/accept'), { items });
    expect(res.status).toBe(204);
    const after = await state();
    expect(after.tasks).toHaveLength(2);
    expect(after.tasks.every((task: { fromMila: boolean }) => task.fromMila)).toBe(true);
    expect(after.mila.suggestions).toEqual([]);
    expect(await t.db.select().from(label).where(eq(label.eventId, eventId))).toHaveLength(1);
  });

  it('keeps rejected and accepted actions away from a plan without a request', async () => {
    await runPlan();
    await decide(POSTERS, 'reject');
    await decide(UIT, 'accept');
    await runPlan();
    expect(refOf(calls[1]!.prompt, POSTERS)).toBeUndefined();
    expect(await open()).toEqual([]);
  });

  it('brings a rejected action back when the organizer asks for it', async () => {
    await runPlan();
    await decide(POSTERS, 'reject');
    plan = (prompt) => bothActions(prompt, ['R']);
    const run = await runPlan('toch affiches bij de bakker');
    expect(run.promptVersion).toBe('promotion-plan@2+request');
    expect(calls[1]!.prompt).toContain('[R] The organizer asks: "toch affiches bij de bakker"');
    expect(await titles()).toEqual([POSTERS, UIT]);
  });

  it('leaves a rejected action alone when the request is about something else', async () => {
    await runPlan();
    await decide(POSTERS, 'reject');
    // Not cited as asked for.
    await runPlan('meer online');
    expect(await titles()).toEqual([UIT]);
  });

  it('never brings back an accepted action, whatever the organizer asks', async () => {
    await runPlan();
    await decide(POSTERS, 'accept');
    plan = (prompt) => bothActions(prompt, ['R']);
    await runPlan('toch affiches');
    expect(await titles()).toEqual([UIT]);
  });

  it('can always accept a whole plan at once', async () => {
    plan = (prompt) =>
      [...prompt.matchAll(/^\[(C\d+)\] ([^|]+) \|/gm)].map(([, ref, title]) =>
        action(title!, [ref!]),
      );
    await runPlan();
    const all = await open();
    expect(all).toHaveLength(MAX_PROMO_ACTIONS);
    const res = await admin.post(url('ai/promotion-plan/accept'), {
      items: all.map((s) => ({
        suggestionId: s.id,
        task: { title: s.title },
        addBudgetLine: false,
      })),
    });
    expect(res.status).toBe(204);
  });
});

describe('promotion on the overview', () => {
  const overview = async () => (await admin.get(url('overview'))).body;
  const promotionHints = async () =>
    (await overview()).mila.hints.filter((hint: { card: string }) => hint.card === 'promotion');

  it('offers a plan with what asking for one needs, then points to her actions', async () => {
    const before = await overview();
    expect(before.promotion).toMatchObject({
      hasPlan: false,
      guard: { state: 'ready', missing: [] },
      budget: { budgetCents: 30000, spentCents: 0, availableCents: 30000 },
    });
    expect(before.mila.makingPromotionPlan).toBe(false);
    expect(await promotionHints()).toEqual([
      { key: 'promotion.setup', card: 'promotion', fingerprint: 'no_plan', highlighted: true },
    ]);

    await runPlan();
    expect((await overview()).promotion).toMatchObject({ hasPlan: true, pendingActions: 2 });
    expect(await promotionHints()).toMatchObject([{ key: 'promotion.review' }]);
  });

  it('keeps a dismissed hint away until there is something new', async () => {
    const dismiss = await admin.post(url('overview/hint-dismissals'), {
      hintKey: 'promotion.setup',
      fingerprint: 'no_plan',
    });
    expect(dismiss.status).toBe(204);
    expect(await promotionHints()).toEqual([]);
    await runPlan();
    expect(await promotionHints()).toMatchObject([{ key: 'promotion.review' }]);
  });

  it('says nothing while she is making a plan', async () => {
    expect((await admin.post(url('ai/promotion-plan'), {})).status).toBe(202);
    expect((await overview()).mila.makingPromotionPlan).toBe(true);
    expect(await promotionHints()).toEqual([]);
  });

  it('shows nothing of Mila on an archived event', async () => {
    await runPlan();
    await t.db
      .insert(aiRun)
      .values(
        (['task_suggestions', 'promotion_plan', 'allocation', 'budget_review'] as const).map(
          (feature) => ({ organizationId: orgId, eventId, feature, trigger: 'on_demand' as const }),
        ),
      );
    await t.db.update(event).set({ status: 'archived' }).where(eq(event.id, eventId));
    const body = await overview();
    expect(body.mila).toEqual({
      enabled: false,
      findingTasks: false,
      openQuestions: 0,
      pendingTaskSuggestions: 0,
      planningBusy: false,
      pendingPlanningSuggestions: 0,
      reviewingBudget: false,
      pendingBudgetLines: 0,
      pendingBudgetLinesFromPreviousEdition: 0,
      makingPromotionPlan: false,
      statusSuggestion: null,
      hints: [],
    });
    expect(body.promotion.pendingActions).toBe(0);
  });
});
