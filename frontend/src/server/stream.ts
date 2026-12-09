import 'server-only';
import { forwardedHeaders } from './api';
import { serverEnv } from './env';

/** An id in a route's path: anything else is a 404 without asking Nest. */
export const isUuid = (value: string): boolean => /^[0-9a-f-]{36}$/i.test(value);

/**
 * Passes a stream of Server-Sent Events from Nest, which the browser can't reach, through to it,
 * for a route handler. Nest checks the session cookie, the caller's access and the body. Closing
 * the page aborts the request to Nest too. A refusal keeps its status, without a body.
 */
export async function forwardStream(
  request: Request,
  path: string,
  {
    method = 'GET',
    body,
    headers = {},
  }: {
    method?: 'GET' | 'POST';
    body?: string;
    /** Added to the response, e.g. the stream protocol `useChat` expects. */
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const upstream = await fetch(new URL(path, serverEnv().BACKEND_URL), {
    method,
    headers: {
      ...(await forwardedHeaders()),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      accept: 'text/event-stream',
    },
    body,
    signal: request.signal,
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    return new Response(null, { status: upstream.status === 200 ? 502 : upstream.status });
  }
  return new Response(upstream.body, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Stops proxies (nginx and the like) from buffering the stream.
      'x-accel-buffering': 'no',
      ...headers,
    },
  });
}
