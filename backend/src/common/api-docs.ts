import { randomBytes } from 'node:crypto';
import type { OpenAPIObject } from '@nestjs/swagger';
import type { Express, Response } from 'express';
import { INTERNAL_SECRET_HEADER } from './internal-secret.middleware.js';

export const API_DOCS_PATH = '/api/docs';
const API_DOCUMENT_PATH = '/api/openapi.json';
const AUTH_DOCUMENT_PATH = '/api/docs/auth.json';

/**
 * Scalar's browser build. The version is pinned and the hash makes the browser refuse anything
 * else. To upgrade, change the version and run:
 * curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A
 */
const SCALAR = {
  url: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.79.0/dist/browser/standalone.js',
  integrity: 'sha384-L1JnNDE1YhW1+DtFBec/sNUonpzUXyLvYkF21NCjmni3yu/untPXTfk5aDHn3a+h',
};

/** What we need of the document Better Auth generates. */
interface AuthDocument {
  components: object;
  servers: { url: string }[];
  paths: Record<string, object>;
}

export interface ApiDocsOptions {
  document: OpenAPIObject;
  authDocument: () => Promise<AuthDocument>;
}

/**
 * The API reference (Scalar), to look through and try out every endpoint. Development only.
 *
 * A browser can't send the internal secret when it opens a page, so these routes are registered
 * before that check. They only describe the API, and never contain the secret: whoever tries out
 * an endpoint fills it in. Every other route still requires it.
 */
export function setupApiDocs(server: Express, { document, authDocument }: ApiDocsOptions): void {
  server.get(API_DOCS_PATH, (_req, res) => sendReference(res));
  server.get(API_DOCUMENT_PATH, (_req, res) => {
    res.json(withInternalSecret(document));
  });
  server.get(AUTH_DOCUMENT_PATH, async (_req, res) => {
    const generated = await authDocument();
    res.json({
      ...withInternalSecret(generated),
      // Better Auth names the public origin (Next.js) as its server; from here it is this origin.
      servers: [{ url: '/api/auth' }],
      paths: withoutOperationSecurity(generated.paths),
    });
  });
}

/** Only in the reference: openapi.json is for Next.js, which adds the header to every call. */
function withInternalSecret<T extends { components?: object }>(document: T) {
  return {
    ...document,
    components: {
      ...document.components,
      securitySchemes: {
        internalSecret: {
          type: 'apiKey',
          in: 'header',
          name: INTERNAL_SECRET_HEADER,
          description: 'INTERNAL_API_SECRET from backend/.env.',
        },
      },
    },
    security: [{ internalSecret: [] }],
  };
}

/**
 * Better Auth gives every operation its own `security`, which would win over the document's: Scalar
 * would then leave out the internal secret.
 */
function withoutOperationSecurity(paths: Record<string, object>) {
  return Object.fromEntries(
    Object.entries(paths).map(([path, operations]) => [
      path,
      Object.fromEntries(
        Object.entries(operations).map(([method, operation]: [string, object]) => [
          method,
          { ...operation, security: undefined },
        ]),
      ),
    ]),
  );
}

function sendReference(res: Response): void {
  const nonce = randomBytes(16).toString('base64');
  const configuration = {
    sources: [
      { title: 'VolunteerOS', url: API_DOCUMENT_PATH },
      { title: 'Better Auth', url: AUTH_DOCUMENT_PATH },
    ],
    authentication: { preferredSecurityScheme: 'internalSecret' },
    // Keeps the secret in this browser, so it is filled in once.
    persistAuth: true,
    // Everything of Scalar's own that would leave this machine is off.
    telemetry: false,
    withDefaultFonts: false,
    hideClientButton: true,
    showDeveloperTools: 'never',
    agent: { disabled: true },
    mcp: { disabled: true },
  };
  res
    .set(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        "style-src 'unsafe-inline'",
        "img-src 'self' data: blob:",
        'font-src data:',
        // Whatever the page does, it can only call this API.
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    )
    .type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <title>VolunteerOS API</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <div id="app"></div>
    <script nonce="${nonce}" src="${SCALAR.url}" integrity="${SCALAR.integrity}" crossorigin="anonymous"></script>
    <script nonce="${nonce}">Scalar.createApiReference('#app', ${JSON.stringify(configuration)});</script>
  </body>
</html>
`);
}
