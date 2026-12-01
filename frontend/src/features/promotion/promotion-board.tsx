'use client';

import { Plus } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import type { PromotionState } from '@/api/generated/types.gen';
import { MilaBadge } from '@/components/mila';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useMarkSuggestionsSeen } from '@/features/ai/use-mark-suggestions-seen';
import { useScrollToMilaProposal } from '@/features/ai/use-scroll-to-mila-proposal';
import { EMPTY_TASK } from '@/features/tasks/schemas';
import { TaskForm } from '@/features/tasks/task-form';
import { useActionFeedback, useTasksContext } from '@/features/tasks/tasks-context';
import { formatCents } from '@/lib/money';
import {
  acceptPromoAction,
  acceptPromoActionsAsIs,
  createPromotionTask,
} from '@/server/promotion/actions';
import { PromoActionCard } from './mila/promo-action-card';
import { PromotionMilaBar } from './mila/promotion-mila-bar';
import { Timeline, type TimelineProps } from './promotion-timeline';
import {
  asIsPromoItem,
  buildTimeline,
  isPromotionLabel,
  promoActionToTaskForm,
  type PromoAction,
} from './schemas';

/**
 * The Promotie tab's main part: Mila in one line on top (her plan opens in a dialog), then the
 * timeline in weeks before the event, where what is planned (Promotie tasks, Mila's or the
 * organizer's own) and what Mila only proposes look different. Managers decide on her actions
 * and add their own (inside a TasksProvider: both open the task dialog); others see the tasks.
 */
export function PromotionBoard({
  eventId,
  state,
  eventStartDate,
  today,
  managed,
  milaShown,
}: {
  eventId: string;
  state: PromotionState;
  /** Brussels calendar days. */
  eventStartDate: string;
  today: string;
  /** For the event's managers, inside a TasksProvider: they add actions and decide on Mila's. */
  managed: boolean;
  /** Whether Mila shows here (`getMilaState`). */
  milaShown: boolean;
}) {
  // A plan made days ago may hold due dates that have passed since: they are due today now, on
  // the timeline and when accepted, instead of becoming overdue tasks straight away.
  const actions = (milaShown ? (state.mila?.suggestions ?? []) : [])
    .filter((s): s is PromoAction => s.kind === 'promo_action')
    .map((action) =>
      action.payload.dueDate < today
        ? { ...action, payload: { ...action.payload, dueDate: today } }
        : action,
    );
  const hasPlan = state.metric.suggested > 0 || actions.length > 0;
  const groups = buildTimeline({ actions, tasks: state.tasks, eventStartDate, today });
  const timeline = { eventId, state, groups, eventStartDate, today, milaShown };

  return (
    <div className="flex flex-col gap-5">
      {milaShown && (
        <PromotionMilaBar eventId={eventId} state={state} actions={actions} hasPlan={hasPlan} />
      )}
      {managed ? <ManagedTimeline actions={actions} {...timeline} /> : <Timeline {...timeline} />}
    </div>
  );
}

/** The timeline with Mila's actions to decide on, and the organizer's own actions to add. */
function ManagedTimeline({ actions, ...timeline }: TimelineProps & { actions: PromoAction[] }) {
  const { eventId } = timeline;
  const t = useTranslations('promotion');
  const tAccept = useTranslations('mila.promotion.accept');
  const { readOnly, event, labels } = useTasksContext();
  const feedback = useActionFeedback();
  const [editing, setEditing] = useState<PromoAction | null>(null);
  const [editingWithBudget, setEditingWithBudget] = useState(true);
  const [addingOwn, setAddingOwn] = useState(false);

  // Rebound when the checkbox changes: the dialog's form submits the action as it is then.
  const acceptOne = useMemo(
    () =>
      editing
        ? acceptPromoAction.bind(
            null,
            eventId,
            editing.id,
            editingWithBudget && editing.payload.estimatedCostCents > 0,
          )
        : null,
    [eventId, editing, editingWithBudget],
  );
  // One action as it is, with its budget line when it costs something.
  const acceptOneAsIs = useAction(acceptPromoActionsAsIs.bind(null, eventId), feedback);
  useMarkSuggestionsSeen(eventId, actions);
  useScrollToMilaProposal();

  const promotionLabel = labels.find(isPromotionLabel);

  return (
    <>
      <Timeline
        {...timeline}
        headerAction={
          !readOnly && (
            <Button size="sm" variant="secondary" onClick={() => setAddingOwn(true)}>
              <Plus aria-hidden />
              {t('own.add')}
            </Button>
          )
        }
        renderAction={(action, marker) => (
          <PromoActionCard
            key={action.id}
            eventId={eventId}
            action={action}
            marker={marker}
            onAccept={() => acceptOneAsIs.executeAsync({ items: [asIsPromoItem(action, true)] })}
            onEdit={() => {
              setEditingWithBudget(true);
              setEditing(action);
            }}
          />
        )}
      />

      <Dialog open={editing !== null} onOpenChange={(isOpen) => !isOpen && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <MilaBadge className="self-start" />
            <DialogTitle>{tAccept('title')}</DialogTitle>
            <DialogDescription>{tAccept('subtitle')}</DialogDescription>
          </DialogHeader>
          {editing && event && acceptOne && (
            <TaskForm
              key={editing.id}
              event={event}
              action={acceptOne}
              defaultValues={promoActionToTaskForm(editing, labels)}
              submitLabel={tAccept('addTask')}
              onDone={() => setEditing(null)}
              onCancel={() => setEditing(null)}
              extra={
                editing.payload.estimatedCostCents > 0 && (
                  <label className="flex items-center gap-2 text-sm font-bold">
                    <input
                      type="checkbox"
                      className="size-4 accent-mila"
                      checked={editingWithBudget}
                      onChange={(change) => setEditingWithBudget(change.target.checked)}
                    />
                    {tAccept('withBudgetLine', {
                      amount: formatCents(editing.payload.estimatedCostCents),
                    })}
                  </label>
                )
              }
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={addingOwn} onOpenChange={setAddingOwn}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('own.title')}</DialogTitle>
            <DialogDescription>{t('own.description')}</DialogDescription>
          </DialogHeader>
          {addingOwn && event && (
            <TaskForm
              event={event}
              action={createPromotionTask.bind(null, eventId)}
              defaultValues={{
                ...EMPTY_TASK,
                labelIds: promotionLabel ? [promotionLabel.id] : [],
              }}
              submitLabel={t('own.save')}
              onDone={() => setAddingOwn(false)}
              onCancel={() => setAddingOwn(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
