'use client';

import { Sparkles } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AiEventState, Label } from '@/api/generated/types.gen';
import { MILA_NAME, MilaAddAll, MilaBar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { milaRunStatus } from '@/features/ai/mila-run';
import { useAiLive } from '@/features/ai/use-ai-live';
import type { PickableSupplier } from '@/features/suppliers/supplier-picker';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { acceptBudgetLinesAsIs } from '@/server/ai/actions';
import { AskBudgetDialog } from './ask-budget-dialog';
import { BudgetInsightCard } from './budget-insight-card';
import {
  budgetBarMessage,
  budgetLineAsIsItem,
  budgetProposals,
  pickableNow,
  type AcceptBudgetLineAsIs,
} from './schemas';

/**
 * "Mila, bekijk mijn begroting" on the budget page, in one line above the table: it opens a
 * dialog to tell her what to take into account. Her proposed lines stand in the table itself
 * (`ProposedBudgetRows`); her insight below this line. Managers only, never on an archived event.
 */
export function BudgetMilaBar({
  eventId,
  state,
  entryCount,
  labels,
  tasks,
  suppliers,
}: {
  eventId: string;
  state: AiEventState;
  entryCount: number;
  labels: Label[];
  tasks: { id: string; title: string }[];
  suppliers: PickableSupplier[];
}) {
  const t = useTranslations('mila.budget');
  useAiLive(eventId);
  const run = milaRunStatus(state.runs, ['budget_review']);
  const thinking = run.status === 'thinking';
  const { lines, insight } = budgetProposals(state.suggestions);
  const [asking, setAsking] = useState(false);
  const feedback = useActionFeedback();
  const asIs = lines
    .map((line) => budgetLineAsIsItem(line, labels, pickableNow(suppliers, tasks)))
    .filter((item): item is AcceptBudgetLineAsIs => item !== null);
  const addAll = useAction(acceptBudgetLinesAsIs.bind(null, eventId), feedback);

  const count = lines.length;
  const message = budgetBarMessage({ thinking, count, entryCount });
  const detail = count > 0 ? t('bar.linesDetail') : t('bar.detail');

  return (
    <>
      <MilaBar
        status={run.status}
        failureReason={run.failureReason}
        message={t(`bar.${message}`, { count })}
        detail={detail}
        actions={
          <>
            <MilaAddAll count={asIs.length} onAddAll={() => addAll.executeAsync({ items: asIs })} />
            <Button
              size="sm"
              variant={count > 0 ? 'mila-soft' : 'mila'}
              disabled={thinking}
              onClick={() => setAsking(true)}
            >
              <Sparkles aria-hidden />
              {t('review', { name: MILA_NAME })}
            </Button>
          </>
        }
      />
      {insight && !thinking && <BudgetInsightCard eventId={eventId} insight={insight} />}
      <AskBudgetDialog eventId={eventId} open={asking} onOpenChange={setAsking} pending={count} />
    </>
  );
}
