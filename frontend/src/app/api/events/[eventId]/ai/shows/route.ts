import { milaShowsOn } from '@/server/ai/queries';

/**
 * Whether Mila shows on an event, for the sidebar's Mila tab: it lives outside the event's pages
 * and only knows the event from the path.
 */
export async function GET(
  _request: Request,
  { params }: RouteContext<'/api/events/[eventId]/ai/shows'>,
) {
  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return Response.json({ shows: false });
  return Response.json(
    { shows: await milaShowsOn(eventId) },
    { headers: { 'cache-control': 'private, no-store' } },
  );
}
