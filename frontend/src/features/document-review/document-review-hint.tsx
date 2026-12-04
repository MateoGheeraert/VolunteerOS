import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { MilaBar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { findDocumentReview } from '@/server/ai/queries';
import { phaseOf } from './review';

/**
 * Mila's one line on the overview while the review of the event's documents waits: reading,
 * failed, or proposals to choose from (docs/info.md §7.12). Nothing once it is finished.
 */
export async function DocumentReviewHint({ eventId }: { eventId: string }) {
  const review = await findDocumentReview(eventId);
  if (!review) return null;
  const phase = phaseOf(review);
  if (phase === 'finished') return null;
  const t = await getTranslations('documentReview');
  const message =
    phase === 'reading'
      ? t('reading')
      : phase === 'failed'
        ? t('failed')
        : t('hint', { count: review.proposals.length });
  return (
    <MilaBar
      status={phase === 'reading' ? 'thinking' : phase === 'failed' ? 'failed' : 'idle'}
      failureReason={review.run?.failureReason ?? null}
      message={message}
      actions={
        <Button asChild size="sm" variant="mila">
          <Link href={`/events/${eventId}/document-review`}>{t('open')}</Link>
        </Button>
      }
    />
  );
}
