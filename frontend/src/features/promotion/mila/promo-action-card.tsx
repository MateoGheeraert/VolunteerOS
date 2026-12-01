'use client';

import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { MilaBadge, MilaDecisionButtons, MilaProposal } from '@/components/mila';
import { Badge } from '@/components/ui/badge';
import { Citations } from '@/features/ai/citations';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { formatDay } from '@/lib/format';
import { formatCents } from '@/lib/money';
import type { PromoAction } from '../schemas';

/**
 * One action of Mila's promotion plan, on the timeline where it would go: what, for whom, when,
 * what it costs and how much work it is, why she proposes it and how to do it. Add it as it is
 * (with its budget line), open it to adjust, or say it isn't needed.
 */
export function PromoActionCard({
  eventId,
  action,
  onAccept,
  onEdit,
  marker,
}: {
  eventId: string;
  action: PromoAction;
  /** Its dot on the timeline. */
  marker?: ReactNode;
  onAccept: () => unknown;
  onEdit: () => void;
}) {
  const t = useTranslations('mila.promotion');
  const tCommon = useTranslations('mila.common');
  const titleId = useId();
  const reject = useRejectSuggestion(eventId, action.id);
  const { payload } = action;

  return (
    <MilaProposal as="li" className="relative flex flex-col gap-3 rounded-xl p-4">
      {marker}
      <MilaBadge className="self-start" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <span id={titleId} className="font-bold">
          {payload.title}
        </span>
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <Badge variant="brand">{t(`action.type.${payload.type}`)}</Badge>
          <Badge variant="outline">{t(`action.effort.${payload.effort}`)}</Badge>
          <Badge variant="outline">
            {payload.estimatedCostCents === 0
              ? t('action.free')
              : formatCents(payload.estimatedCostCents)}
          </Badge>
          <span className="text-muted-foreground">
            {tCommon('dueBy', { date: formatDay(payload.dueDate) })}
          </span>
        </div>
        {payload.audience && (
          <p className="text-sm text-muted-foreground">
            {t('action.audience', { audience: payload.audience })}
          </p>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer font-bold text-mila-ink">{t('action.howTo')}</summary>
          <p className="mt-1.5 whitespace-pre-line text-muted-foreground">{payload.howTo}</p>
        </details>
      </div>
      <p className="text-sm text-mila-ink">{action.explanation}</p>
      <Citations citations={action.citations} />
      <MilaDecisionButtons
        kind="new"
        describedBy={titleId}
        onAccept={onAccept}
        onEdit={onEdit}
        onReject={reject.executeAsync}
      />
    </MilaProposal>
  );
}
