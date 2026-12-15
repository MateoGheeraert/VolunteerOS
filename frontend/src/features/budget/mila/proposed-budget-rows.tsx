'use client';

import { Plus } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { AiEventState, Label } from '@/api/generated/types.gen';
import { MilaBadge, MilaDecisionButtons, MilaProposal } from '@/components/mila';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Citations } from '@/features/ai/citations';
import { useMarkSuggestionsSeen } from '@/features/ai/use-mark-suggestions-seen';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { useScrollToMilaProposal } from '@/features/ai/use-scroll-to-mila-proposal';
import { LabelChip, labelsOf } from '@/features/labels/label-chip';
import type { PickableSupplier } from '@/features/suppliers/supplier-picker';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { acceptBudgetLine, acceptBudgetLinesAsIs } from '@/server/ai/actions';
import { BudgetEntryForm } from '../budget-entry-form';
import {
  budgetLineAsIsItem,
  budgetLineToForm,
  budgetProposals,
  pickableNow,
  type BudgetLineSuggestion,
  type PickableNow,
} from './schemas';

/** Links the save button at the bottom of the modal to the form above it. */
const ACCEPT_FORM_ID = 'budget-mila-accept-form';

/**
 * Mila's proposed lines in the budget table itself, above the real ones: dashed and lavender,
 * with her estimate in the estimated column. Add one as proposed, open it in the budget line
 * form first, or say it isn't needed. A line without an amount opens the form.
 */
export function ProposedBudgetRows({
  eventId,
  state,
  labels,
  tasks,
  suppliers,
}: {
  eventId: string;
  state: AiEventState;
  labels: Label[];
  tasks: { id: string; title: string }[];
  suppliers: PickableSupplier[];
}) {
  const t = useTranslations('mila.budget');
  const tCommon = useTranslations('common');
  const { lines } = budgetProposals(state.suggestions);
  const [editing, setEditing] = useState<BudgetLineSuggestion | null>(null);
  const [saving, setSaving] = useState(false);
  useMarkSuggestionsSeen(eventId, lines);
  useScrollToMilaProposal();

  if (lines.length === 0) return null;
  return (
    <>
      {lines.map((line) => (
        <ProposedRow
          key={line.id}
          eventId={eventId}
          line={line}
          labels={labels}
          pickable={pickableNow(suppliers, tasks)}
          onEdit={() => setEditing(line)}
        />
      ))}

      <Dialog open={editing !== null} onOpenChange={(isOpen) => !isOpen && setEditing(null)}>
        <DialogContent size="md">
          <DialogHeader>
            <MilaBadge className="self-start" />
            <DialogTitle>{t('acceptTitle')}</DialogTitle>
            <DialogDescription>
              {editing ? <EstimateBasis line={editing} /> : t('acceptSubtitle')}
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="flex flex-col gap-6">
              <BudgetEntryForm
                key={editing.id}
                outsideSave={{ formId: ACCEPT_FORM_ID, onPendingChange: setSaving }}
                eventId={eventId}
                action={acceptBudgetLine.bind(null, eventId, editing.id)}
                defaultValues={budgetLineToForm(editing, labels, pickableNow(suppliers, tasks))}
                labels={labels}
                tasks={tasks}
                suppliers={suppliers}
                onDone={() => setEditing(null)}
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-5">
                <Button type="submit" form={ACCEPT_FORM_ID} variant="mila" disabled={saving}>
                  <Plus aria-hidden />
                  {t('add')}
                </Button>
                <Button variant="ghost" className="ml-auto" onClick={() => setEditing(null)}>
                  {tCommon('cancel')}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One proposed line as a table row: what, her estimate (and where it comes from), and why. */
function ProposedRow({
  eventId,
  line,
  labels,
  pickable,
  onEdit,
}: {
  eventId: string;
  line: BudgetLineSuggestion;
  labels: Label[];
  pickable: PickableNow;
  onEdit: () => void;
}) {
  const t = useTranslations('mila.budget');
  const titleId = useId();
  const feedback = useActionFeedback();
  const asIs = budgetLineAsIsItem(line, labels, pickable);
  const add = useAction(acceptBudgetLinesAsIs.bind(null, eventId), feedback);
  const reject = useRejectSuggestion(eventId, line.id);
  const { payload } = line;
  const isIncome = payload.type === 'income';
  const lineLabels = labelsOf(labels, payload.labelIds);

  return (
    <MilaProposal
      as="li"
      className="mx-2 my-1.5 flex flex-col gap-2 rounded-xl px-3 py-2.5 sm:px-4"
    >
      <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span id={titleId} className="font-bold text-mila-ink">
            <span className="sr-only">{isIncome ? t('income') : t('expense')}: </span>
            {payload.title}
          </span>
          <span className="flex flex-wrap items-center gap-1.5 text-xs">
            <MilaBadge />
            <Badge variant="secondary">{t(`origin.${payload.origin}`)}</Badge>
            {payload.task && (
              <Badge variant="outline">{t('forTask', { title: payload.task.title })}</Badge>
            )}
            {payload.supplier && (
              <Badge variant="outline">{t('supplier', { name: payload.supplier.name })}</Badge>
            )}
            {lineLabels.map((label) => (
              <LabelChip key={label.id} label={label} />
            ))}
          </span>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-x-2 text-right text-sm tabular-nums sm:w-[15.75rem]">
          <span
            className={cn(
              'font-bold',
              payload.estimate ? (isIncome ? 'text-status-ok' : 'text-status-bad') : '',
            )}
          >
            {payload.estimate ? (
              <>
                <span className="sr-only">{t('estimate')}: </span>
                {isIncome ? '+ ' : '− '}
                {formatCents(payload.estimate.cents)}
              </>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </span>
          {payload.actualCents ? (
            <span className={cn('font-bold', isIncome ? 'text-status-ok' : 'text-status-bad')}>
              <span className="sr-only">{t('actual')}: </span>
              {isIncome ? '+ ' : '− '}
              {formatCents(payload.actualCents)}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        <EstimateBasis line={line} />
      </p>
      <p className="text-sm text-mila-ink">{line.explanation}</p>
      <Citations citations={line.citations} />
      <MilaDecisionButtons
        kind="new"
        describedBy={titleId}
        onAccept={() => (asIs ? add.executeAsync({ items: [asIs] }) : onEdit())}
        onEdit={onEdit}
        onReject={reject.executeAsync}
      />
    </MilaProposal>
  );
}

/**
 * Where the estimate comes from, so it can be checked: last year's amount (and how it scaled to
 * this year's visitors), the richtprijs to ask a quote for, or the organizer's own words.
 */
export function EstimateBasis({ line }: { line: BudgetLineSuggestion }) {
  const t = useTranslations('mila.budget');
  const { estimate } = line.payload;
  if (!estimate) return <>{line.payload.actualCents ? t('fromRequest') : t('noAmount')}</>;
  if (estimate.basis === 'request') return <>{t('fromRequest')}</>;
  if (estimate.basis === 'richtprijs') {
    return (
      <>
        {t('richtprijs', {
          min: formatCents(estimate.minCents),
          max: formatCents(estimate.maxCents),
        })}
      </>
    );
  }
  const { source } = estimate;
  if (estimate.scaled && source.attendance !== null && estimate.targetAttendance !== null) {
    return (
      <>
        {t('fromPreviousScaled', {
          event: source.eventName,
          amount: formatCents(source.actualCents),
          attendance: source.attendance,
          estimate: formatCents(estimate.cents),
          target: estimate.targetAttendance,
        })}
      </>
    );
  }
  return (
    <>{t('fromPrevious', { event: source.eventName, amount: formatCents(source.actualCents) })}</>
  );
}
