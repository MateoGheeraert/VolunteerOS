import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { DocumentReviewView } from '@/features/document-review/document-review-view';
import { getDocumentReview } from '@/server/ai/queries';
import { getEvent } from '@/server/events/queries';

export const metadata: Metadata = { title: 'Voorstellen uit je documenten' };

export default function DocumentReviewPage({
  params,
}: PageProps<'/events/[eventId]/document-review'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-card bg-card" />}>
      <DocumentReview params={params} />
    </Suspense>
  );
}

/**
 * What Mila read in the documents the event was created with (docs/info.md §7.12). Not in the
 * sidebar: creating the event leads here, and the overview links here while it waits. Only for
 * who manages the event, and gone once it is archived, like the rest of Mila.
 */
async function DocumentReview({
  params,
}: Pick<PageProps<'/events/[eventId]/document-review'>, 'params'>) {
  const { eventId } = await params;
  const [event, review] = await Promise.all([getEvent(eventId), getDocumentReview(eventId)]);
  if (event.status === 'archived') notFound();
  return <DocumentReviewView eventId={eventId} review={review} />;
}
