import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_INTERNAL_SECRET } from './env.js';
import { createTestApp, type TestApp } from './test-app.js';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Like a browser opening the page: no internal secret. */
const open = (path: string) => request(t.app.getHttpServer()).get(path);

describe('the API reference', () => {
  it.each(['/api/docs', '/api/openapi.json', '/api/docs/auth.json'])(
    'opens %s without the internal secret, and never contains it',
    async (path) => {
      const res = await open(path);
      expect(res.status).toBe(200);
      expect(res.text).not.toContain(TEST_INTERNAL_SECRET);
    },
  );

  it.each(['/api/openapi.json', '/api/docs/auth.json'])(
    'asks for the internal secret on every operation of %s',
    async (path) => {
      const { body } = await open(path);
      expect(body.security).toEqual([{ internalSecret: [] }]);
      const operations = Object.values<object>(body.paths).flatMap((item) => Object.values(item));
      expect(operations.filter((operation) => operation.security)).toEqual([]);
    },
  );

  it('lets the page call nothing but this API', async () => {
    const res = await open('/api/docs');
    expect(res.headers['content-security-policy']).toContain("connect-src 'self'");
  });

  it('describes our endpoints and the Better Auth ones', async () => {
    const api = await open('/api/openapi.json');
    expect(api.body.paths).toHaveProperty(['/api/events']);
    const auth = await open('/api/docs/auth.json');
    expect(auth.body.paths).toHaveProperty(['/sign-in/email']);
    expect(auth.body.servers).toEqual([{ url: '/api/auth' }]);
  });

  it.each(['/api/events', '/api/auth/get-session', '/api/docs/other'])(
    'still requires the secret on %s',
    async (path) => {
      expect((await open(path)).status).toBe(403);
    },
  );

  it('does not expose the generator of Better Auth', async () => {
    const path = '/api/auth/open-api/generate-schema';
    expect((await open(path).set('x-internal-secret', TEST_INTERNAL_SECRET)).status).toBe(404);
  });
});
