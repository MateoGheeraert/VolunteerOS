import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiRunWorker } from '../src/ai/runs/ai-run-worker.service.js';
import {
  activityLog,
  aiRun,
  aiSuggestion,
  aiUsage,
  budgetEntry,
  event,
  eventAudience,
  shift,
  supplier,
  task,
  team,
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
  eventId = (
    await admin.createEvent({
      withDocuments: true,
      // Far ahead, so no date in these tests is ever past.
      startsAt: '2030-12-12T14:00:00+01:00',
      endsAt: '2030-12-12T23:00:00+01:00',
    })
  ).id;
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
  before: null,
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

describe('reading the documents', () => {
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
        earlierEvents: [{ document: 'A', date: '2029-12-13', cites: ['A1'] }],
        location: { value: 'Dorpsplein', cites: ['A1'] },
      },
      tasks: {
        tasks: [
          aTask('Tent huren', ['A2'], { dueDate: '12-01', assigneeName: 'Jan' }),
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
      payload: { assignee: null, dueDate: '2030-11-30', description: 'Vorige keer: Jan' },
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
      eventStartsAt: '2030-12-12T13:00:00.000Z',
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

describe('the review', () => {
  /** A script and a budget read into one proposal of every type. */
  async function readEverything() {
    await start(
      [
        'verslag.txt',
        'Opbouw woensdag 11 december vanaf 17u\nTent huren: Lotte, tegen 1 december\nAffiches maken\nBar 14u-18u: 3 man\nDorpsplein, voor gezinnen',
      ],
      ['kosten.csv', 'Tent;350;Tentpalace;info@tentpalace.be'],
    );
    answers = {
      event: {
        ...NOTHING.event,
        location: { value: 'Dorpsplein', cites: ['A5'] },
        buildUpStart: { date: '2030-12-11', time: '17:00', cites: ['A1'] },
        audiences: { values: ['families'], cites: ['A5'] },
      },
      tasks: {
        tasks: [
          aTask('Tent huren', ['A2'], { dueDate: '12-01', assigneeName: 'Lotte' }),
          aTask('Affiches maken', ['A3'], { promotion: true }),
        ],
      },
      planning: {
        teams: [
          {
            name: 'Bar',
            description: null,
            meetingPoint: null,
            cites: ['A4'],
            shifts: [{ date: null, start: '14:00', end: '18:00', people: 3, cites: ['A4'] }],
          },
          {
            name: 'Opbouw',
            description: null,
            meetingPoint: null,
            cites: ['A1'],
            shifts: [
              { date: '2030-12-11', start: '17:00', end: '21:00', people: 4, cites: ['A1'] },
            ],
          },
        ],
      },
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
        ],
        suppliers: [
          {
            name: 'Tentpalace',
            category: 'tents_and_furniture',
            contactName: null,
            email: 'info@tentpalace.be',
            phone: null,
            website: null,
            cites: ['B1'],
          },
        ],
      },
    };
    const run = await read();
    expect(run.status).toBe('succeeded');
    const review = await admin.get(url());
    expect(review.status).toBe(200);
    return { runId: run.id, review: review.body as { proposals: { id: string; title: string }[] } };
  }
  const idsOf = (proposals: { id: string; title: string }[], ...titles: string[]) =>
    proposals.filter(({ title }) => titles.includes(title)).map(({ id }) => id);

  it('shows what was read, for whom manages the event', async () => {
    const { review } = await readEverything();
    expect(review).toMatchObject({
      context: 'Dit jaar geen tombola.',
      finishedAt: null,
      datesChanged: false,
      run: { feature: 'document_review', status: 'succeeded' },
      documents: [
        { name: 'verslag.txt', subject: 'this_event', state: 'read', readUpTo: null, reason: null },
        { name: 'kosten.csv', subject: 'this_event', state: 'read' },
      ],
      notTaken: [],
      leftOut: 0,
    });
    expect(review.proposals.map(({ title }) => title).sort()).toEqual([
      'Affiches maken',
      'Bar',
      'Doelgroepen',
      'Locatie',
      'Opbouw',
      'Opbouw begint',
      'Tent',
      'Tent huren',
      'Tentpalace',
    ]);
    const { client: member } = await t.inviteMember(admin, orgId, 'Mil', 'mil@example.com');
    expect((await member.get(url())).status).toBe(403);
    expect((await admin.get(url('', (await admin.createEvent()).id))).status).toBe(404);
  });

  it('adds what is on through the normal services, and rejects the rest for good', async () => {
    const { runId, review } = await readEverything();
    const kept = idsOf(
      review.proposals,
      'Locatie',
      'Opbouw begint',
      'Doelgroepen',
      'Tent huren',
      'Affiches maken',
      'Bar',
      'Opbouw',
      'Tent',
    );
    const res = await admin.post(url('/finish'), { runId, accepted: kept });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ added: 8, skipped: 0 });

    const [after] = await t.db.select().from(event).where(eq(event.id, eventId));
    expect(after).toMatchObject({
      location: 'Dorpsplein',
      setupStartsAt: new Date('2030-12-11T16:00:00Z'),
    });
    const [audience] = await t.db.select().from(eventAudience);
    expect(audience).toMatchObject({ eventId, audiences: ['families'] });
    const tasks = await t.db.select().from(task).where(eq(task.eventId, eventId));
    expect(
      tasks
        .toSorted((x, y) => x.title.localeCompare(y.title))
        .map(({ title, dueDate, assigneeName }) => [title, dueDate, assigneeName]),
    ).toEqual([
      ['Affiches maken', null, null],
      ['Tent huren', '2030-12-01', 'Lotte'],
    ]);
    const teams = await t.db.select().from(team).where(eq(team.eventId, eventId));
    expect(teams.map(({ name }) => name).sort()).toEqual(['Bar', 'Opbouw']);
    expect(await t.db.select().from(shift)).toHaveLength(2);
    // Tentpalace was switched off: the line comes without it, and it is not created.
    const [line] = await t.db.select().from(budgetEntry);
    expect(line).toMatchObject({
      title: 'Tent',
      estimatedCents: 35_000,
      actualCents: null,
      supplierId: null,
    });
    expect(await t.db.select().from(supplier)).toEqual([]);

    const proposals = await proposalsOf();
    expect(proposals.filter(({ status }) => status === 'accepted')).toHaveLength(8);
    expect(
      proposals.filter(({ status }) => status === 'rejected').map(({ title }) => title),
    ).toEqual(['Tentpalace']);
    // The changes carry their proposal as the source.
    const created = await t.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.entityType, 'task'), eq(activityLog.action, 'created')));
    expect(created.every(({ sourceType }) => sourceType === 'ai_suggestion')).toBe(true);

    expect((await admin.get(url())).body).toMatchObject({ proposals: [] });
    expect((await admin.get(url())).body.finishedAt).not.toBeNull();
    // Mila looks for what is still missing.
    expect(
      (await runsOf(eventId)).filter(({ feature }) => feature === 'task_suggestions'),
    ).toMatchObject([{ status: 'queued', trigger: 'event_created' }]);
    const again = await admin.post(url('/finish'), { runId, accepted: [] });
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/^finished/);
  });

  it('links a supplier that is added along, and skips what exists by now', async () => {
    const { runId, review } = await readEverything();
    await admin.post(`/api/events/${eventId}/tasks`, { title: 'tent HUREN' });
    const res = await admin.post(url('/finish'), {
      runId,
      accepted: idsOf(review.proposals, 'Tent', 'Tentpalace', 'Tent huren'),
    });
    expect(res.body).toEqual({ added: 2, skipped: 1 });
    const [created] = await t.db.select().from(supplier);
    expect(created).toMatchObject({ name: 'Tentpalace', email: 'info@tentpalace.be' });
    const [line] = await t.db.select().from(budgetEntry);
    expect(line!.supplierId).toBe(created!.id);
    expect((await proposalsOf()).find(({ title }) => title === 'Tent huren')).toMatchObject({
      status: 'dismissed_stale',
    });
  });

  it('closes the open team card whose name an added team took', async () => {
    const { runId, review } = await readEverything();
    await t.db.insert(aiSuggestion).values({
      organizationId: orgId,
      eventId,
      runId,
      kind: 'team_suggestion',
      dedupKey: 'team:bar',
      title: 'Bar',
      explanation: 'Nodig.',
      payload: {
        name: 'Bar',
        description: null,
        defaultMeetingPoint: null,
        shifts: [
          { startsAt: '2030-12-14T13:00:00.000Z', endsAt: '2030-12-14T17:00:00.000Z', capacity: 2 },
        ],
      },
    });

    const res = await admin.post(url('/finish'), {
      runId,
      accepted: idsOf(review.proposals, 'Bar'),
    });

    expect(res.body).toEqual({ added: 1, skipped: 0 });
    const [card] = await t.db
      .select()
      .from(aiSuggestion)
      .where(eq(aiSuggestion.kind, 'team_suggestion'));
    expect(card?.status).toBe('dismissed_stale');
  });

  it('cuts a build-up shift to the hours the event has, when the build-up is switched off', async () => {
    const { runId, review } = await readEverything();
    const res = await admin.post(url('/finish'), {
      runId,
      accepted: idsOf(review.proposals, 'Opbouw'),
    });
    // The build-up on Friday falls outside Saturday's hours entirely.
    expect(res.body).toEqual({ added: 0, skipped: 1 });
    expect(await t.db.select().from(team)).toEqual([]);
  });

  it('refuses a review that was read again, or whose event moved', async () => {
    const { runId, review } = await readEverything();
    const ids = idsOf(review.proposals, 'Tent huren');
    expect(
      (await admin.post(url('/finish'), { runId: crypto.randomUUID(), accepted: ids })).body
        .message,
    ).toMatch(/^changed/);
    expect(
      (await admin.post(url('/finish'), { runId, accepted: [crypto.randomUUID()] })).status,
    ).toBe(409);

    await admin.patch(`/api/events/${eventId}`, {
      startsAt: '2030-12-13T14:00:00+01:00',
      endsAt: '2030-12-13T23:00:00+01:00',
    });
    expect((await admin.get(url())).body.datesChanged).toBe(true);
    const moved = await admin.post(url('/finish'), { runId, accepted: ids });
    expect(moved.status).toBe(409);
    expect(moved.body.message).toMatch(/^dates_changed/);

    const reading = await admin.post(url('/read-again'));
    expect(reading.status).toBe(200);
    expect(reading.body).toMatchObject({ feature: 'document_review', status: 'queued' });
    await read();
    const fresh = (await admin.get(url())).body;
    expect(fresh.datesChanged).toBe(false);
    expect(fresh.run.id).not.toBe(runId);
  });

  it('is gone on an archived event', async () => {
    const { runId } = await readEverything();
    await admin.post(`/api/events/${eventId}/archive`);
    expect((await admin.post(url('/finish'), { runId, accepted: [] })).status).toBe(409);
    expect((await admin.post(url('/read-again'))).status).toBe(409);
  });

  it('is not there for another organization', async () => {
    const { runId, review } = await readEverything();
    const stranger = t.client();
    await stranger.signUp('Sam', 'sam@example.com');
    await stranger.createOrganization('Andere');
    expect((await stranger.get(url())).status).toBe(404);
    expect((await stranger.post(url('/read-again'))).status).toBe(404);
    const finish = await stranger.post(url('/finish'), {
      runId,
      accepted: review.proposals.map(({ id }) => id),
    });
    expect(finish.status).toBe(404);
    expect((await proposalsOf()).every(({ status }) => status === 'pending')).toBe(true);
  });

  it('gives the hours shifts may fall in without what is only proposed', async () => {
    await readEverything();
    expect((await admin.get(url())).body.hours).toEqual({
      startsAt: '2030-12-12T13:00:00.000Z',
      endsAt: '2030-12-12T22:00:00.000Z',
    });
  });
});
