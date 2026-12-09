import { forwardStream, isUuid } from '@/server/stream';

/** The live AI updates of an event (Server-Sent Events), passed through from Nest. */
export async function GET(
  request: Request,
  { params }: RouteContext<'/api/events/[eventId]/ai/stream'>,
) {
  const { eventId } = await params;
  if (!isUuid(eventId)) return new Response(null, { status: 404 });
  return forwardStream(request, `/api/events/${eventId}/ai/stream`);
}
