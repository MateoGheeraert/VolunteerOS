import { forwardedHeaders } from '@/server/api';
import { serverEnv } from '@/server/env';

/**
 * Asking Mila in her chat (`useChat`): the question goes through to Nest, which the browser
 * can't reach, and her answer streams back as an AI SDK UI message stream (Server-Sent Events). Nest checks the session cookie, the
 * caller's access to the event and the body. Leaving the page stops her answer too.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<'/api/events/[eventId]/ai/chat'>,
) {
  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return new Response(null, { status: 404 });

  const upstream = await fetch(new URL(`/api/events/${eventId}/ai/chat`, serverEnv().BACKEND_URL), {
    method: 'POST',
    headers: {
      ...(await forwardedHeaders()),
      'content-type': 'application/json',
      accept: 'text/event-stream',
    },
    body: await request.text(),
    signal: request.signal,
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    // Her refusals (archived event, Mila off) keep their status; the body says nothing more.
    return new Response(null, { status: upstream.status === 200 ? 502 : upstream.status });
  }
  return new Response(upstream.body, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
      // Tells `useChat` which stream protocol this is.
      'x-vercel-ai-ui-message-stream': 'v1',
    },
  });
}
