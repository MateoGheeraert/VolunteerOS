import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp, type TestClient } from './test-app.js';

/**
 * Asking Mila for a queued run while AI is on. The model is a mock, so no request ever leaves the
 * test, and nothing processes the queued jobs.
 */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ respond: () => ({}) });
});
afterAll(() => t.close());

let admin: TestClient;
let eventId: string;

beforeEach(async () => {
  await t.reset();
  admin = t.client();
  await admin.signUp('Ada Admin', 'ada@example.com');
  await admin.createOrganization('Chiro Sint-Jan');
  eventId = (await admin.createEvent()).id;
});

const review = (body: object) => admin.post(`/api/events/${eventId}/ai/budget-review`, body);

describe('asking while a run is unfinished', () => {
  it('returns the unfinished run when asked the same again', async () => {
    const first = await review({ instruction: 'De zaal is gratis' });
    expect(first.status).toBe(202);
    const again = await review({ instruction: 'De zaal is gratis' });
    expect(again.status).toBe(202);
    expect(again.body.id).toBe(first.body.id);
  });

  it('refuses a different instruction instead of dropping it', async () => {
    expect((await review({ instruction: 'De zaal is gratis' })).status).toBe(202);

    const other = await review({ instruction: 'We verkopen ook hotdogs' });
    expect(other.status).toBe(409);
    expect(other.body.message).toMatch(/already working/i);
    expect((await review({})).status).toBe(409);
  });
});
