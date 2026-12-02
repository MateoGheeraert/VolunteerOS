import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiRunWorker } from '../src/ai/runs/ai-run-worker.service.js';
import {
  activityLog,
  aiRun,
  aiSuggestion,
  aiUsage,
  documentReview,
  documentReviewSource,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/** Setting up an event from documents (docs/info.md §7.12). */

let t: TestApp;

/** What the scripted model answers per area; a function so a test can make it fail. */
interface Answers {
  event: object;
  tasks: object;
  planning: object;
  budget: object;
}
const NOTHING: Answers = {
  event: {
    earlierEvents: [],
    description: null,
    location: null,
    expectedAttendance: null,
    buildUpStart: null,
    teardownEnd: null,
    audiences: null,
    audienceDescription: null,
    ages: null,
    region: null,
    entryPrice: null,
    pitch: null,
    promotionBudget: null,
  },
  tasks: { tasks: [] },
  planning: { teams: [] },
  budget: { lines: [], suppliers: [] },
};
let answers: Answers = NOTHING;
let prompts: string[] = [];
let failing: keyof Answers | null = null;

const areaOf = (prompt: string): keyof Answers => {
  if (prompt.includes('Find the work to be done')) return 'tasks';
  if (prompt.includes('Find the teams of helpers')) return 'planning';
  if (prompt.includes('Find the income and the costs')) return 'budget';
  return 'event';
};

beforeAll(async () => {
  t = await createTestApp({
    respond: ({ prompt }) => {
      prompts.push(prompt);
      const area = areaOf(prompt);
      if (area === failing) throw new Error('The model is down');
      return answers[area];
    },
  });
});
afterAll(() => t.close());

let admin: TestClient;
let orgId: string;
let eventId: string;

beforeEach(async () => {
  await t.reset();
  answers = NOTHING;
  prompts = [];
  failing = null;
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  orgId = (await admin.createOrganization('Chiro Sint-Jan')).id;
  eventId = (await admin.createEvent({ withDocuments: true })).id;
});

const url = (path = '', event = eventId) => `/api/events/${event}/ai/document-review${path}`;

/** A confirmed file of the event with these contents. */
async function uploadText(
  name: string,
  text: string,
  { event = eventId, mimeType = 'text/plain', client = admin } = {},
) {
  const bytes = new TextEncoder().encode(text);
  const created = await client.post(`/api/events/${event}/uploads`, {
    name,
    mimeType,
    sizeBytes: bytes.byteLength,
  });
  if (created.status !== 201) throw new Error(`upload failed: ${created.text}`);
  const id = created.body.id as string;
  const key = t.files.uploads.at(-1)!.key;
  t.files.put(key);
  t.files.contents.set(key, bytes);
  const confirmed = await client.post(`/api/events/${event}/uploads/${id}/confirm`);
  if (confirmed.status !== 200) throw new Error(`confirm failed: ${confirmed.text}`);
  return id;
}

/** Carries out the event's queued run; returns how it ended. */
async function read() {
  const run = (await runsOf(eventId)).find(
    ({ feature, status }) => feature === 'document_review' && status === 'queued',
  );
  if (!run) throw new Error('no queued document review');
  await t.app.get(AiRunWorker).handle({ runId: run.id });
  const [after] = await t.db.select().from(aiRun).where(eq(aiRun.id, run.id));
  return after!;
}

const proposalsOf = async (event = eventId) =>
  (await t.db.select().from(aiSuggestion).where(eq(aiSuggestion.eventId, event))).filter(
    ({ kind }) => kind === 'document_proposal',
  );

const aTask = (title: string, cites: string[], more = {}) => ({
  kind: 'work',
  title,
  description: null,
  priority: 'medium',
  dueDate: null,
  daysBefore: null,
  time: null,
  done: false,
  assigneeRef: null,
  assigneeName: null,
  promotion: false,
  cites,
  ...more,
});

const runsOf = (event: string) => t.db.select().from(aiRun).where(eq(aiRun.eventId, event));

describe('creating an event with documents', () => {
  it('leaves the task suggestions for after the review', async () => {
    expect(await runsOf(eventId)).toEqual([]);
    const without = await admin.createEvent();
    expect((await runsOf(without.id)).map((run) => run.feature)).toEqual(['task_suggestions']);
  });
});

describe('giving Mila documents', () => {
  it('keeps what each file is about and the context, in order', async () => {
    const script = await uploadText('draaiboek.txt', 'Tent huren');
    const budget = await uploadText('kosten.csv', 'Tent;350', { mimeType: 'text/csv' });
    const res = await admin.post(url(), {
      context: '  Dit is een eerste vergadering. ',
      sources: [
        { uploadId: script, subject: 'earlier_event' },
        { uploadId: budget, subject: 'this_event' },
      ],
    });
    expect(res.status).toBe(204);

    const [review] = await t.db.select().from(documentReview);
    expect(review).toMatchObject({
      organizationId: orgId,
      eventId,
      context: 'Dit is een eerste vergadering.',
      finishedAt: null,
    });
    const sources = await t.db
      .select()
      .from(documentReviewSource)
      .orderBy(documentReviewSource.position);
    expect(sources.map(({ uploadId, subject }) => [uploadId, subject])).toEqual([
      [script, 'earlier_event'],
      [budget, 'this_event'],
    ]);
    const log = await t.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.entityType, 'document_review')));
    expect(log).toMatchObject([{ action: 'created', eventId, entityId: review!.id }]);
    // The context is free text: never in the log.
    expect(JSON.stringify(log[0]!.changes)).not.toContain('vergadering');
    expect(await runsOf(eventId)).toMatchObject([{ feature: 'document_review', status: 'queued' }]);
  });

  it('happens once per event', async () => {
    const source = { uploadId: await uploadText('a.txt', 'a'), subject: 'this_event' };
    expect((await admin.post(url(), { sources: [source] })).status).toBe(204);
    const again = await admin.post(url(), { sources: [source] });
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/^exists/);
  });

  it('refuses files that are not a ready document of the event', async () => {
    const start = (...ids: string[]) =>
      admin.post(url(), {
        sources: ids.map((uploadId) => ({ uploadId, subject: 'this_event' })),
      });
    const good = await uploadText('a.txt', 'a');
    const other = (await admin.createEvent()).id;
    const elsewhere = await uploadText('b.txt', 'b', { event: other });
    const pdf = await uploadText('c.pdf', 'c', { mimeType: 'application/pdf' });
    const pending = await admin.post(`/api/events/${eventId}/uploads`, {
      name: 'd.txt',
      mimeType: 'text/plain',
      sizeBytes: 1,
    });
    expect((await start()).status).toBe(400);
    expect((await start(good, good)).status).toBe(400);
    expect((await start(elsewhere)).status).toBe(400);
    expect((await start(pdf)).status).toBe(400);
    expect((await start(pending.body.id as string)).status).toBe(400);
    expect((await start(good, good, elsewhere, pdf)).status).toBe(400);
    const tooLong = await admin.post(url(), {
      context: 'x'.repeat(2001),
      sources: [{ uploadId: good, subject: 'this_event' }],
    });
    expect(tooLong.status).toBe(400);
    expect(await t.db.select().from(documentReview)).toEqual([]);
  });

  it('is for who manages the event, on an event that is not archived', async () => {
    const body = { sources: [{ uploadId: await uploadText('a.txt', 'a'), subject: 'this_event' }] };
    const { client: member } = await t.inviteMember(admin, orgId, 'Mil', 'mil@example.com');
    expect((await member.post(url(), body)).status).toBe(403);

    const stranger = t.client();
    await stranger.signUp('Sam', 'sam@example.com');
    await stranger.createOrganization('Andere');
    expect((await stranger.post(url(), body)).status).toBe(404);

    await admin.post(`/api/events/${eventId}/archive`);
    expect((await admin.post(url(), body)).status).toBe(409);
  });

  it('is not available without file storage', async () => {
    expect((await admin.get('/api/ai/document-review')).body).toEqual({ available: true });
    const body = { sources: [{ uploadId: await uploadText('a.txt', 'a'), subject: 'this_event' }] };
    t.files.enabled = false;
    expect((await admin.get('/api/ai/document-review')).body).toEqual({ available: false });
    expect((await admin.post(url(), body)).status).toBe(409);
  });
});

describe('reading the documents', () => {
  const start = async (...files: [name: string, text: string, subject?: string][]) => {
    const sources = [];
    for (const [name, text, subject = 'this_event'] of files) {
      sources.push({
        uploadId: await uploadText(name, text, {
          mimeType: name.endsWith('.csv') ? 'text/csv' : 'text/plain',
        }),
        subject,
      });
    }
    const res = await admin.post(url(), { context: 'Dit jaar geen tombola.', sources });
    expect(res.status).toBe(204);
    return sources;
  };

  it('asks about each area over the same sources, and saves what is grounded', async () => {
    const [script] = await start(
      [
        'draaiboek.txt',
        'Kerstmarkt 13 december 2025\nTent huren (Jan): 1 december',
        'earlier_event',
      ],
      ['kosten.csv', 'Tent;350'],
    );
    answers = {
      event: {
        ...NOTHING.event,
        earlierEvents: [{ document: 'A', date: '2025-12-13', cites: ['A1'] }],
        location: { value: 'Dorpsplein', cites: ['A1'] },
      },
      tasks: {
        tasks: [
          aTask('Tent huren', ['A2'], { dueDate: '12-11', assigneeName: 'Jan' }),
          aTask('Verzonnen', ['Z9']),
          aTask('Kerstmarkt', ['A1'], { kind: 'program' }),
        ],
      },
      planning: NOTHING.planning,
      budget: {
        lines: [
          {
            type: 'expense',
            title: 'Tent',
            amount: 350,
            notes: null,
            supplier: 'Tentpalace',
            cites: ['B1'],
          },
          {
            type: 'expense',
            title: 'Drank',
            amount: 99,
            notes: null,
            supplier: null,
            cites: ['B1'],
          },
        ],
        suppliers: [],
      },
    };
    expect(await read()).toMatchObject({
      status: 'succeeded',
      promptVersion: 'document-review@1',
    });

    expect(prompts).toHaveLength(4);
    for (const prompt of prompts) {
      expect(prompt).toContain('[R] Dit jaar geen tombola.');
      expect(prompt).toContain('[A2] Tent huren (Jan): 1 december');
      expect(prompt).toContain('[B1] Tent | 350');
    }
    expect(await t.db.select().from(aiUsage)).toHaveLength(4);

    const proposals = await proposalsOf();
    expect(proposals.every(({ status }) => status === 'pending')).toBe(true);
    expect(proposals.map(({ title }) => title).sort()).toEqual([
      'Locatie',
      'Tent',
      'Tent huren',
      'Tentpalace',
    ]);
    const tent = proposals.find(({ title }) => title === 'Tent huren')!;
    expect(tent).toMatchObject({
      payload: { assignee: null, dueDate: '2026-12-10', description: 'Vorige keer: Jan' },
      citations: [
        {
          type: 'document',
          id: script!.uploadId,
          label: 'draaiboek.txt, regel 2',
          quote: 'Tent huren (Jan): 1 december',
        },
      ],
    });
    const [review] = await t.db.select().from(documentReview);
    expect(review!.result).toMatchObject({
      eventStartsAt: '2026-12-12T13:00:00.000Z',
      documents: [{ state: 'read' }, { state: 'read' }],
      notTaken: [
        { title: 'Programma (1 regel)', reason: 'timetable' },
        { title: 'Drank', reason: 'no_amount' },
      ],
      leftOut: 0,
    });
  });

  it('shows its proposals on none of the event pages, and only its review decides', async () => {
    await start(['a.txt', 'Tent huren']);
    answers = { ...NOTHING, tasks: { tasks: [aTask('Tent huren', ['A1'])] } };
    await read();
    const [proposal] = await proposalsOf();
    expect((await admin.get(`/api/events/${eventId}/ai`)).body.suggestions).toEqual([]);
    const rejected = await admin.post(
      `/api/events/${eventId}/ai/suggestions/${proposal!.id}/reject`,
    );
    expect(rejected.status).toBe(404);
  });

  it('reads the others when one can not be read, and says why', async () => {
    await start(['goed.txt', 'Tent huren'], ['leeg.txt', ' \n ']);
    answers = { ...NOTHING, tasks: { tasks: [aTask('Tent huren', ['A1'])] } };
    expect(await read()).toMatchObject({ status: 'succeeded' });
    const [review] = await t.db.select().from(documentReview);
    expect(review!.result!.documents).toMatchObject([
      { state: 'read' },
      { state: 'unreadable', reason: 'no_text' },
    ]);
    expect(await proposalsOf()).toHaveLength(1);
  });

  it('fails when none can be read, keeping why', async () => {
    await start(['leeg.txt', ' ']);
    expect(await read()).toMatchObject({ status: 'failed', failureReason: 'failed' });
    expect(prompts).toEqual([]);
    const [review] = await t.db.select().from(documentReview);
    expect(review!.result!.documents).toMatchObject([{ state: 'unreadable', reason: 'no_text' }]);
  });

  it('is all or nothing: one area that fails leaves no proposals', async () => {
    await start(['a.txt', 'Tent huren']);
    answers = { ...NOTHING, tasks: { tasks: [aTask('Tent huren', ['A1'])] } };
    failing = 'budget';
    expect(await read()).toMatchObject({ status: 'failed', failureReason: 'unavailable' });
    expect(await proposalsOf()).toEqual([]);
  });

  it('says how far it got in a long file', async () => {
    await start(['lang.txt', `${'woord '.repeat(150)}\n`.repeat(200)]);
    await read();
    const [review] = await t.db.select().from(documentReview);
    expect(review!.result!.documents).toMatchObject([{ state: 'cut', readUpTo: 'regel 111' }]);
  });
});
