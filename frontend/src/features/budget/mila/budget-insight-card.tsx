'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { MilaBubble } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { useMarkSuggestionsSeen } from '@/features/ai/use-mark-suggestions-seen';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import type { BudgetInsightSuggestion } from './schemas';

/** "−€ 420,00" / "+€ 1.660,00": the sign says which way it goes. */
const signed = (cents: number) => `${cents < 0 ? '−' : '+'}${formatCents(Math.abs(cents))}`;

/**
 * What the budget's numbers mean: Mila's words on top, the figures the app computed below
 * (result, fixed and variable parts, per visitor last time, fewer or more visitors). Nothing to
 * accept; each review replaces it, and it can be put away until then.
 */
export function BudgetInsightCard({
  eventId,
  insight,
}: {
  eventId: string;
  insight: BudgetInsightSuggestion;
}) {
  const t = useTranslations('mila.budget.insight');
  const hide = useRejectSuggestion(eventId, insight.id);
  useMarkSuggestionsSeen(eventId, [insight]);
  const figures = insight.payload;
  const previousName = figures.previousEdition?.name ?? '';

  return (
    <MilaBubble message={insight.title} detail={insight.explanation}>
      {figures.basis === 'none' ? null : (
        <div className="flex flex-col gap-3 text-sm">
          {figures.basis === 'previous_edition' && (
            <p className="text-xs text-muted-foreground">
              {t('basisPrevious', { event: previousName, target: figures.expectedAttendance ?? 0 })}
            </p>
          )}
          <dl className="grid gap-1">
            <div className="flex justify-between gap-3">
              <dt className="font-bold text-muted-foreground">{t('result')}</dt>
              <dd
                className={cn(
                  'font-bold tabular-nums',
                  figures.resultCents < 0 ? 'text-status-bad' : 'text-status-ok',
                )}
              >
                {signed(figures.resultCents)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t('income')}</dt>
              <dd className="text-right tabular-nums">
                {formatCents(figures.incomeCents)}
                <span className="block text-xs text-muted-foreground">
                  {t('split', {
                    fixed: formatCents(figures.split.fixedIncomeCents),
                    variable: formatCents(figures.split.variableIncomeCents),
                  })}
                </span>
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t('expenses')}</dt>
              <dd className="text-right tabular-nums">
                {formatCents(figures.expenseCents)}
                <span className="block text-xs text-muted-foreground">
                  {t('split', {
                    fixed: formatCents(figures.split.fixedExpenseCents),
                    variable: formatCents(figures.split.variableExpenseCents),
                  })}
                </span>
              </dd>
            </div>
          </dl>

          {figures.perVisitor && (
            <div className="flex flex-col gap-1">
              <p className="font-bold text-mila-ink">
                {t('perVisitorTitle', { event: previousName })}
              </p>
              <p className="tabular-nums">
                {t('perVisitor', {
                  income: formatCents(figures.perVisitor.incomeCents),
                  expenses: formatCents(figures.perVisitor.expenseCents),
                })}
              </p>
              {figures.perVisitor.lines.length > 0 && (
                <ul className="text-xs text-muted-foreground">
                  {figures.perVisitor.lines.map((line) => (
                    <li key={`${line.type}-${line.title}`} className="tabular-nums">
                      {t('perVisitorLine', { title: line.title, amount: formatCents(line.cents) })}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {figures.scenarios.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="font-bold text-mila-ink">{t('scenariosTitle')}</p>
              <ul className="flex flex-col gap-0.5">
                {figures.scenarios.map((scenario) => (
                  <li key={scenario.changePercent} className="tabular-nums">
                    {t('scenario', {
                      attendance: scenario.attendance,
                      change: `${scenario.changePercent > 0 ? '+' : '−'}${Math.abs(scenario.changePercent)}`,
                      result: signed(scenario.resultCents),
                      difference: signed(scenario.differenceCents),
                    })}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <Button
        size="sm"
        variant="ghost"
        className="self-start text-mila-ink/75 hover:text-mila-ink"
        disabled={hide.isPending}
        onClick={() => hide.execute()}
      >
        <X aria-hidden />
        {t('hide')}
      </Button>
    </MilaBubble>
  );
}
