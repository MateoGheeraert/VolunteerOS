import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aiRun,
  aiSuggestion,
  aiUsage,
  event,
  type AiSuggestionKind,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/**
 * When Mila can't be asked or her proposals can't be taken over, the same for every feature: on an
 * archived event, without AI, and while she is busy.
 */

const NOBODY = '00000000-0000-4000-8000-000000000000';
const RULE = { kind: 'max_shifts', scope: 'event', volunteerId: NOBODY, maxShifts: 1 };

/** Every way to ask Mila for something, with a valid body. */
const ASKS: [path: string, body: object][] = [
  ['task-suggestions', {}],
  ['promotion-plan', {}],
  ['shift-suggestions', {}],
  ['allocation', {}],
  ['budget-review', {}],
  ['task-drafts', { text: 'Tent huren' }],
  ['rule-drafts', { text: 'Jan niet aan de bar' }],
];

/** Every way to take over a proposal: its kind and payload, and how it is accepted. */
const ACCEPTS: {
  kind: AiSuggestionKind;
  payload: object;
  request: (id: string) => [path: string, body: object];
}[] = [
  {
    kind: 'task_suggestion',
    payload: { title: 'Tent huren', description: null, priority: 'high', dueDate: null },
    request: (suggestionId) => [
      'task-suggestions/accept',
      { items: [{ suggestionId, task: { title: 'Tent huren' } }] },
    ],
  },
  {
    kind: 'question',
    payload: { options: [], eventField: null },
    request: (id) => [`suggestions/${id}/answer`, { text: 'Peeters' }],
  },
  {
    kind: 'update_event',
    payload: { field: 'location', value: 'Kerkplein' },
    request: (id) => [`suggestions/${id}/accept-update`, {}],
  },
  {
    kind: 'promo_action',
    payload: {
      catalogKey: 'posters-local-shops',
      title: 'Affiches',
      type: 'offline',
      audience: 'buurt',
      weeksBefore: 3,
      dueDate: '2026-12-01',
      estimatedCostCents: 0,
      effort: 'low',
      howTo: '',
    },
    request: (suggestionId) => [
      'promotion-plan/accept',
      { items: [{ suggestionId, task: { title: 'Affiches' }, addBudgetLine: false }] },
    ],
  },
  {
    kind: 'budget_line',
    payload: {
      type: 'expense',
      title: 'Unisono',
      origin: 'typical',
      estimate: null,
      labelIds: [],
      supplier: null,
      task: null,
    },
    request: (suggestionId) => [
      'budget-review/accept',
      {
        items: [
          { suggestionId, entry: { type: 'expense', title: 'Unisono', estimatedCents: 100 } },
        ],
      },
    ],
  },
  {
    kind: 'team_suggestion',
    payload: {
      name: 'Kassa',
      description: null,
      defaultMeetingPoint: null,
      shifts: [
        {
          startsAt: '2026-12-12T14:00:00+01:00',
          endsAt: '2026-12-12T18:00:00+01:00',
          capacity: 2,
        },
      ],
    },
    request: (suggestionId) => [
      'shift-suggestions/accept-teams',
      { items: [{ suggestionId, team: { name: 'Kassa' }, shifts: [] }] },
    ],
  },
  {
    kind: 'shift_change',
    payload: {
      type: 'add_shift',
      teamId: NOBODY,
      teamName: 'Bar',
      shiftId: null,
      startsAt: '2026-12-12T14:00:00+01:00',
      endsAt: '2026-12-12T18:00:00+01:00',
      fromCapacity: null,
      capacity: 2,
    },
    request: (suggestionId) => ['shift-suggestions/accept-changes', { items: [{ suggestionId }] }],
  },
  {
    kind: 'planning_rule',
    payload: {
      kind: 'max_shifts',
      scope: 'event',
      person: { name: 'Jan', volunteerId: NOBODY, candidates: [] },
      other: null,
      teamName: null,
      maxShifts: 1,
      time: null,
      quote: 'maar 1 shift',
      applicationId: NOBODY,
    },
    request: (suggestionId) => [
      'allocation/accept-note-rules',
      { items: [{ suggestionId, rule: RULE }] },
    ],
  },
  {
    kind: 'allocation',
    payload: {
      placements: [{ applicationId: NOBODY, shiftId: NOBODY, reasons: [] }],
      gaps: [],
      unplaced: [],
      proposed: 1,
      accepted: 0,
      rulesApplied: 0,
      rulesFromNotes: 0,
    },
    request: (suggestionId) => [
      'allocation/accept-placements',
      { suggestionId, placements: [{ applicationId: NOBODY, shiftId: NOBODY }] },
    ],
  },
];

let t: TestApp;
let admin: TestClient;
let orgId: string;
let eventId: string;

async function setUp() {
  await t.reset();
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('Chiro Sint-Jan')).id;
  eventId = (await admin.createEvent()).id;
  await t.clearRuns();
}

const post = (path: string, body: object) => admin.post(`/api/events/${eventId}/ai/${path}`, body);

async function suggest(kind: AiSuggestionKind, payload: object): Promise<string> {
  const [run] = await t.db
    .insert(aiRun)
    .values({
      organizationId: orgId,
      eventId,
      feature: 'task_suggestions',
      trigger: 'on_demand',
      status: 'succeeded',
    })
    .returning();
  const [row] = await t.db
    .insert(aiSuggestion)
    .values({
      organizationId: orgId,
      eventId,
      runId: run!.id,
      kind,
      dedupKey: `${kind}:test`,
      title: 'Voorstel',
      explanation: 'Omdat.',
      payload,
      citations: [],
    })
    .returning();
  return row!.id;
}

describe('with Mila available', () => {
  beforeAll(async () => {
    t = await createTestApp({ respond: () => ({ tasks: [], rules: [] }) });
  });
  afterAll(() => t.close());
  beforeEach(setUp);

  const archive = () => t.db.update(event).set({ status: 'archived' }).where(eq(event.id, eventId));
  const ARCHIVED = { statusCode: 409, message: 'An archived event cannot be changed' };

  it.each(ASKS)('refuses %s on an archived event', async (path, body) => {
    await archive();
    const res = await post(path, body);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject(ARCHIVED);
    expect(await t.db.select().from(aiRun)).toEqual([]);
    expect(await t.db.select().from(aiUsage)).toEqual([]);
  });

  it.each(ACCEPTS)('refuses accepting a $kind on an archived event', async (accept) => {
    const id = await suggest(accept.kind, accept.payload);
    await archive();
    const res = await post(...accept.request(id));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject(ARCHIVED);
    const [row] = await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.id, id));
    expect(row!.status).toBe('pending');
  });

  it('refuses rejecting or dropping a proposal on an archived event', async () => {
    const allocation = ACCEPTS.find((accept) => accept.kind === 'allocation')!;
    const id = await suggest(allocation.kind, allocation.payload);
    await archive();
    const [, placements] = allocation.request(id);
    for (const res of [
      await post(`suggestions/${id}/reject`, {}),
      await post('allocation/discard-placements', placements),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject(ARCHIVED);
    }
    const [row] = await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.id, id));
    expect(row!.status).toBe('pending');
  });

  it.each([
    ['task-drafts', 'tasks', { tasks: [{ title: 'Tent huren' }] }],
    ['rule-drafts', 'rules', { rules: [RULE] }],
  ])('refuses creating from %s on an archived event', async (path, what, body) => {
    const draft = await post(path, { text: 'Tent huren' });
    expect(draft.status).toBe(200);
    await archive();
    const res = await post(`${path}/${draft.body.runId}/${what}`, body);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject(ARCHIVED);
  });

  it('says run_busy while she works on another request', async () => {
    expect((await post('budget-review', { instruction: 'De zaal is gratis' })).status).toBe(202);
    const res = await post('budget-review', { instruction: 'Ook hotdogs' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(/^run_busy: /),
    });

    await t.db.insert(aiRun).values({
      organizationId: orgId,
      eventId,
      feature: 'task_drafting',
      trigger: 'on_demand',
      status: 'running',
    });
    const draft = await post('task-drafts', { text: 'Tent huren' });
    expect(draft.status).toBe(409);
    expect(draft.body.message).toMatch(/^run_busy: /);
  });

  it("says cap_reached once the month's budget is used up", async () => {
    await t.db.insert(aiUsage).values({
      organizationId: orgId,
      feature: 'task_drafting',
      trigger: 'on_demand',
      model: 'openai:gpt-5.4-mini',
      promptVersion: 'test',
      outcome: 'success',
      costMillicents: 1_000_000_000,
    });
    const res = await post('task-drafts', { text: 'Tent huren' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/^cap_reached: /);
  });

  it('answers with the run in the same shape everywhere', async () => {
    const asked = await post('budget-review', { instruction: 'De zaal is gratis' });
    const run = {
      id: expect.any(String),
      feature: 'budget_review',
      trigger: 'on_demand',
      status: 'queued',
      failureReason: null,
      dropped: [],
      createdAt: expect.any(String),
      finishedAt: null,
    };
    expect(asked.body).toEqual(run);
    const state = (await admin.get(`/api/events/${eventId}/ai`)).body;
    expect(state.runs).toEqual([run]);
  });
});

describe('without an API key', () => {
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(setUp);

  it.each(ASKS.filter(([path]) => path !== 'promotion-plan'))(
    'refuses %s as unavailable',
    async (path, body) => {
      const res = await post(path, body);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        statusCode: 409,
        message: 'unavailable: AI is not available',
      });
      expect(await t.db.select().from(aiRun)).toEqual([]);
    },
  );

  it('refuses a promotion plan as unavailable once the guards allow one', async () => {
    const audience = await admin.put(`/api/events/${eventId}/promotion/audience`, {
      audiences: ['families'],
      description: null,
      ageMin: null,
      ageMax: null,
      region: null,
      entryPriceCents: null,
      pitch: null,
      promotionBudgetCents: null,
    });
    expect(audience.status).toBe(200);
    await t.db
      .update(event)
      .set({
        startsAt: new Date(Date.now() + 40 * 24 * 60 * 60 * 1000),
        endsAt: new Date(Date.now() + 41 * 24 * 60 * 60 * 1000),
      })
      .where(eq(event.id, eventId));
    const res = await post('promotion-plan', {});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/^unavailable: /);
  });

  it('queues nothing when an event is made', async () => {
    await admin.createEvent({ name: 'Quiz' });
    expect(await t.db.select().from(aiRun)).toEqual([]);
  });
});
