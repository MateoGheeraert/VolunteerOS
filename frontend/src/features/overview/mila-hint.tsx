'use client';

import { ArrowRight, ListPlus, Search, Shuffle, Sparkles, Users, X } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { MILA_NAME, MILA_PROPOSALS_QUERY, MilaHint, MilaThinking } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { AskBudgetDialog } from '@/features/budget/mila/ask-budget-dialog';
import { AskShiftsDialog } from '@/features/planning/mila/ask-shifts-dialog';
import {
  AskPromotionDialog,
  type PlanContext,
} from '@/features/promotion/mila/ask-promotion-dialog';
import { TaskDraftDialog } from '@/features/tasks/mila/task-draft-dialog';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { requestTaskSuggestions } from '@/server/ai/actions';
import { requestAllocation } from '@/server/ai/planning-actions';
import { dismissMilaHint } from '@/server/events/overview-actions';
import type { MilaHint as Hint } from './overview-types';

/** What she says and offers for one hint. */
interface HintContent {
  title: string;
  body: string;
  chip: string;
  actions: ReactNode;
  /** The dialog one of the actions opens. */
  dialog?: ReactNode;
}

/**
 * Mila's hint in a card. The highlighted one (at most one on the page) is shown in full: her face,
 * what she offers and her buttons. Others are a small chip that opens into the same thing, so she
 * is there without taking over. Asking her for something opens the same dialog as on its page.
 * "Niet nu" puts the hint away until its situation changes. Must be inside a TasksProvider:
 * drafting tasks uses the task context.
 */
export function OverviewMilaHint({
  eventId,
  hint,
  pending = 0,
  pendingFromPreviousEdition = 0,
  plan,
}: {
  eventId: string;
  hint: Hint;
  /** Her proposals on this card's page still waiting for a decision. */
  pending?: number;
  /** How many of her budget lines last edition had. */
  pendingFromPreviousEdition?: number;
  /** For the promotion card: what the plan dialog shows. */
  plan?: PlanContext;
}) {
  const t = useTranslations('overview.mila');
  const tMila = useTranslations('mila');
  const tAudience = useTranslations('promotion.audience');
  const feedback = useActionFeedback();
  const [drafting, setDrafting] = useState(false);
  const [asking, setAsking] = useState(false);
  const dismiss = useAction(dismissMilaHint.bind(null, eventId), feedback);
  const find = useAction(requestTaskSuggestions.bind(null, eventId), feedback);
  const allocate = useAction(requestAllocation.bind(null, eventId), feedback);
  const name = MILA_NAME;
  const count = pending;
  const allFromPrevious = count > 0 && pendingFromPreviousEdition === count;

  const busy = dismiss.isPending || find.isPending || allocate.isPending;

  const review = (page: string) => (
    <Button asChild size="sm" variant="mila">
      <Link href={`/events/${eventId}/${page}?${MILA_PROPOSALS_QUERY}`}>
        {t('review')}
        <ArrowRight aria-hidden />
      </Link>
    </Button>
  );
  const ask = (label: string) => (
    <Button size="sm" variant="mila" disabled={busy} onClick={() => setAsking(true)}>
      <Sparkles aria-hidden />
      {label}
    </Button>
  );
  const findMissing = (
    <Button size="sm" variant="mila" disabled={busy} onClick={() => find.execute()}>
      <Search aria-hidden />
      {tMila('tasks.findMissing')}
    </Button>
  );
  const askDialog = { eventId, open: asking, onOpenChange: setAsking, pending };

  // Every hint the backend knows: a new one fails to compile until it is here.
  const hints: Record<Hint['key'], () => HintContent> = {
    'tasks.setup': () => ({
      title: t('setupTitle'),
      body: tMila('tasks.bar.detail'),
      chip: t('setupChip'),
      actions: (
        <>
          {findMissing}
          <Button size="sm" variant="mila-soft" onClick={() => setDrafting(true)}>
            <ListPlus aria-hidden />
            {tMila('tasks.helpCreate')}
          </Button>
        </>
      ),
      dialog: <TaskDraftDialog eventId={eventId} open={drafting} onOpenChange={setDrafting} />,
    }),
    'tasks.review': () => ({
      title: t('reviewTitle', { count }),
      body: t('reviewBody'),
      chip: t('reviewChip', { count }),
      actions: review('tasks'),
    }),
    'tasks.find_missing': () => ({
      title: t('findTitle'),
      body: t('findBody'),
      chip: t('findChip'),
      actions: findMissing,
    }),
    'planning.setup': () => ({
      title: t('planningSetupTitle'),
      body: t('planningSetupBody'),
      chip: t('planningSetupTitle'),
      actions: ask(tMila('planning.bar.suggestShifts')),
      dialog: <AskShiftsDialog {...askDialog} />,
    }),
    'planning.review': () => ({
      title: t('planningReviewTitle', { count }),
      body: t('reviewBody'),
      chip: t('planningReviewChip', { count }),
      actions: review('planning'),
    }),
    'planning.allocate': () => ({
      title: t('planningAllocateTitle'),
      body: t('planningAllocateBody'),
      chip: t('planningAllocateChip'),
      actions: (
        <Button size="sm" variant="mila" disabled={busy} onClick={() => allocate.execute()}>
          <Shuffle aria-hidden />
          {tMila('planning.bar.allocate', { name })}
        </Button>
      ),
    }),
    'budget.setup': () => ({
      title: tMila('budget.bar.idleEmpty'),
      body: t('budgetSetupBody'),
      chip: t('budgetSetupChip'),
      actions: ask(tMila('budget.review', { name })),
      dialog: <AskBudgetDialog {...askDialog} />,
    }),
    'budget.review': () => ({
      // "3 posten die vorige editie wel had" when that is what they all are.
      title: allFromPrevious
        ? t('budgetReviewTitlePrevious', { count })
        : t('budgetReviewTitle', { count }),
      body:
        pendingFromPreviousEdition > 0 && !allFromPrevious
          ? t('budgetReviewBodyMixed', { count: pendingFromPreviousEdition })
          : t('budgetReviewBody'),
      chip: t('budgetReviewChip', { count }),
      actions: review('budget'),
    }),
    'promotion.setup': () => ({
      title: t('promotionSetupTitle'),
      body: t('promotionSetupBody'),
      chip: t('promotionSetupTitle'),
      actions: ask(tMila('promotion.bar.help')),
      dialog: plan && <AskPromotionDialog {...askDialog} context={plan} hasPlan={false} />,
    }),
    'promotion.audience': () => ({
      title: tMila('promotion.bar.blocked'),
      body: tMila('promotion.bar.blockedDetail'),
      chip: t('promotionSetupTitle'),
      actions: (
        <Button asChild size="sm" variant="mila">
          <Link href={`/events/${eventId}/promotion?publiek=open`}>
            <Users aria-hidden />
            {tAudience('fill')}
          </Link>
        </Button>
      ),
    }),
    'promotion.review': () => ({
      title: t('promotionReviewTitle', { count }),
      body: t('reviewBody'),
      chip: t('promotionReviewChip', { count }),
      actions: review('promotion'),
    }),
  };
  const content = hints[hint.key]();

  return (
    <>
      <MilaHint
        chip={content.chip}
        title={content.title}
        body={content.body}
        defaultExpanded={hint.highlighted}
        actions={
          <>
            {content.actions}
            <Button
              size="sm"
              variant="ghost"
              className="text-mila-ink/75 hover:text-mila-ink"
              disabled={busy}
              onClick={() => dismiss.execute({ hintKey: hint.key, fingerprint: hint.fingerprint })}
            >
              <X aria-hidden />
              {t('dismiss')}
            </Button>
          </>
        }
      />
      {content.dialog}
    </>
  );
}

/** While Mila works on a card's subject, in that card. */
export function MilaWorking({ on }: { on: 'tasks' | 'planning' | 'budget' | 'promotion' }) {
  const t = useTranslations('mila');
  return (
    <MilaThinking>
      {on === 'planning' ? t('planning.bar.working') : t(`${on}.bar.thinking`)}
    </MilaThinking>
  );
}
