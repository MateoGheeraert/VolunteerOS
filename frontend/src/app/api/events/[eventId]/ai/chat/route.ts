import { forwardStream, isUuid } from '@/server/stream';

/**
 * Asking Mila in her chat (`useChat`): the question goes through to Nest, and her answer streams
 * back as an AI SDK UI message stream. Leaving the page stops her answer too.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<'/api/events/[eventId]/ai/chat'>,
) {
  const { eventId } = await params;
  if (!isUuid(eventId)) return new Response(null, { status: 404 });
  return forwardStream(request, `/api/events/${eventId}/ai/chat`, {
    method: 'POST',
    body: await request.text(),
    // Tells `useChat` which stream protocol this is.
    headers: { 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}
