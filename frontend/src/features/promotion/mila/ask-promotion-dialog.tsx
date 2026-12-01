'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { PromotionState } from '@/api/generated/types.gen';
import { MILA_NAME, MilaAskDialog } from '@/components/mila';
import { useAskMila } from '@/features/ai/use-ask-mila';
import { formatCents } from '@/lib/money';
import { requestPromotionPlan } from '@/server/promotion/actions';

/** What she works with, shown in the dialog: the part of the Promotie state it needs. */
export type PlanContext = Pick<PromotionState, 'guard' | 'budget'>;

/**
 * "Maak promotieplan", on the Promotie tab and from the overview: what is missing from the Publiek,
 * how little time is left and the budget she works with, and an optional steer ("geen drukwerk").
 */
export function AskPromotionDialog({
  eventId,
  context,
  open,
  onOpenChange,
  pending,
  hasPlan,
}: {
  eventId: string;
  context: PlanContext;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Actions still open: a new plan replaces them. */
  pending: number;
  /** She made a plan before: this asks for a new one. */
  hasPlan: boolean;
}) {
  const t = useTranslations('mila.promotion');
  const ask = useAskMila(requestPromotionPlan, eventId, onOpenChange);
  return (
    <MilaAskDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('ask.title', { name: MILA_NAME })}
      description={t('ask.description')}
      placeholder={t('ask.placeholder')}
      replaces={pending > 0}
      submitLabel={hasPlan ? t('bar.remake') : t('ask.make')}
      {...ask}
      extra={<WorksWith eventId={eventId} context={context} onLeave={() => onOpenChange(false)} />}
    />
  );
}

function WorksWith({
  eventId,
  context,
  onLeave,
}: {
  eventId: string;
  context: PlanContext;
  /** The link goes to the Publiek: the dialog would stay open over it. */
  onLeave: () => void;
}) {
  const t = useTranslations('mila.promotion.ask');
  const { guard, budget } = context;
  return (
    <>
      {guard.missing.length > 0 && (
        <p className="rounded-xl bg-status-warn-bg px-3 py-2 text-sm font-semibold text-status-warn">
          {t('missing', {
            fields: guard.missing.map((field) => t(`missingField.${field}`)).join(', '),
          })}{' '}
          <Link
            href={`/events/${eventId}/promotion?publiek=open`}
            scroll={false}
            onClick={onLeave}
            className="underline underline-offset-4"
          >
            {t('missingLink')}
          </Link>
        </p>
      )}
      {guard.lastMinute && (
        <p className="rounded-xl bg-status-warn-bg px-3 py-2 text-sm font-semibold text-status-warn">
          {t('lastMinute', { days: guard.daysLeft })}
        </p>
      )}
      <p className="rounded-xl bg-mila-tint px-3 py-2 text-sm text-mila-ink">
        {budget.budgetCents === null
          ? t('noBudget')
          : t('budgetLine', {
              available: formatCents(budget.availableCents ?? 0),
              budget: formatCents(budget.budgetCents),
            })}
      </p>
    </>
  );
}
