'use client';

import { CalendarClock } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { MilaAddAll, MilaBadge, MilaDecisionButtons, MilaProposal } from '@/components/mila';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Citations } from '@/features/ai/citations';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { LabelChip, labelsOf } from '@/features/labels/label-chip';
import { formatDay } from '@/lib/format';
import { acceptTaskSuggestion, acceptTaskSuggestionsAsIs } from '@/server/ai/actions';
import { PriorityBadge } from '../task-badges';
import { TaskForm } from '../task-form';
import { useActionFeedback, useTasksContext } from '../tasks-context';
import { asIsItem, suggestionToTaskForm, type TaskSuggestion } from './schemas';

/**
 * The tasks Mila proposes, where they would go: in the list, or in the board's "te doen" column.
 * Add one as it is, open it in the task dialog first, or say it isn't needed. Renders its items
 * without a list around them: list items, or articles on the board.
 */
export function ProposedTasks({
  eventId,
  suggestions,
  as,
}: {
  eventId: string;
  suggestions: TaskSuggestion[];
  as: 'li' | 'article';
}) {
  const t = useTranslations('mila.tasks');
  const { event, labels } = useTasksContext();
  const [editing, setEditing] = useState<TaskSuggestion | null>(null);
  return (
    <>
      {suggestions.map((suggestion) => (
        <ProposedTask
          key={suggestion.id}
          eventId={eventId}
          suggestion={suggestion}
          as={as}
          onEdit={() => setEditing(suggestion)}
        />
      ))}
      <Dialog open={editing !== null} onOpenChange={(isOpen) => !isOpen && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <MilaBadge className="self-start" />
            <DialogTitle>{t('acceptTitle')}</DialogTitle>
            <DialogDescription>{t('acceptSubtitle')}</DialogDescription>
          </DialogHeader>
          {editing && event && (
            <TaskForm
              key={editing.id}
              event={event}
              action={acceptTaskSuggestion.bind(null, eventId, editing.id)}
              defaultValues={suggestionToTaskForm(editing, labels)}
              submitLabel={t('addTask')}
              onDone={() => setEditing(null)}
              onCancel={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ProposedTask({
  eventId,
  suggestion,
  as,
  onEdit,
}: {
  eventId: string;
  suggestion: TaskSuggestion;
  as: 'li' | 'article';
  onEdit: () => void;
}) {
  const titleId = useId();
  const feedback = useActionFeedback();
  const add = useAction(acceptTaskSuggestionsAsIs.bind(null, eventId), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);
  const { labels } = useTasksContext();
  const { payload } = suggestion;

  return (
    <MilaProposal as={as} className="flex flex-col gap-2.5 p-4">
      <MilaBadge className="self-start" />
      <span id={titleId} className="font-bold text-mila-ink">
        {payload.title}
      </span>
      {payload.description && (
        <p className="text-sm whitespace-pre-line text-muted-foreground">{payload.description}</p>
      )}
      <span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <PriorityBadge priority={payload.priority} />
        {payload.dueDate && (
          <span className="inline-flex items-center gap-1 font-semibold text-muted-foreground">
            <CalendarClock className="size-4" aria-hidden />
            {formatDay(payload.dueDate)}
          </span>
        )}
        {labelsOf(labels, payload.labelIds ?? []).map((label) => (
          <LabelChip key={label.id} label={label} />
        ))}
      </span>
      <p className="text-sm text-mila-ink">{suggestion.explanation}</p>
      <Citations citations={suggestion.citations} />
      <MilaDecisionButtons
        kind="new"
        describedBy={titleId}
        onAccept={() => add.executeAsync({ items: [asIsItem(suggestion, labels)] })}
        onEdit={onEdit}
        onReject={reject.executeAsync}
      />
    </MilaProposal>
  );
}

/** "Alles toevoegen (3)" for her tasks. */
export function AddAllTasks({
  eventId,
  suggestions,
}: {
  eventId: string;
  suggestions: TaskSuggestion[];
}) {
  const feedback = useActionFeedback();
  const { labels } = useTasksContext();
  const addAll = useAction(acceptTaskSuggestionsAsIs.bind(null, eventId), feedback);
  return (
    <MilaAddAll
      count={suggestions.length}
      onAddAll={() => addAll.executeAsync({ items: suggestions.map((s) => asIsItem(s, labels)) })}
    />
  );
}
