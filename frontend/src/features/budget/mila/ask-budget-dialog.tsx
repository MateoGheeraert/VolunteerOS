'use client';

import { useTranslations } from 'next-intl';
import { MILA_NAME, MilaAskDialog } from '@/components/mila';
import { useAskMila } from '@/features/ai/use-ask-mila';
import { requestBudgetReview } from '@/server/ai/actions';

/**
 * "Mila, bekijk mijn begroting", on the budget page and from the overview: what she should take
 * into account ("de zaal krijgen we gratis, we verkopen ook hotdogs"), or nothing, and she reviews
 * from last edition and the checklist.
 */
export function AskBudgetDialog({
  eventId,
  open,
  onOpenChange,
  pending,
}: {
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Lines still open: a new review replaces them. */
  pending: number;
}) {
  const t = useTranslations('mila.budget.ask');
  const ask = useAskMila(requestBudgetReview, eventId, onOpenChange);
  return (
    <MilaAskDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title', { name: MILA_NAME })}
      description={t('description')}
      placeholder={t('placeholder')}
      help={t('help')}
      replaces={pending > 0}
      submitLabel={t('submit')}
      {...ask}
    />
  );
}
