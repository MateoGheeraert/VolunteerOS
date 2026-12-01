import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  activityLog,
  aiRun,
  documentReview,
  documentReviewSource,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/** Setting up an event from documents (docs/info.md §7.12). */

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({ aiAvailable: true });
});
afterAll(() => t.close());

let admin: TestClient;
let orgId: string;
let eventId: string;

beforeEach(async () => {
  await t.reset();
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
