'use client';

import { useTranslations } from 'next-intl';
import type { AiEventState } from '@/api/generated/types.gen';
import { MilaBar } from '@/components/mila';
import { milaRunStatus } from '@/features/ai/mila-run';
import { useAiLive } from '@/features/ai/use-ai-live';
import { useMarkSuggestionsSeen } from '@/features/ai/use-mark-suggestions-seen';
import { useScrollToMilaProposal } from '@/features/ai/use-scroll-to-mila-proposal';
import { MilaTaskCards } from './mila-cards';
import { taskProposals } from './proposals';
import { AddAllTasks } from './proposed-tasks';
import { TaskMilaActions } from './task-mila-actions';

/**
 * Mila on the task page, in one line above the board, with her questions and values for empty
 * event fields below it. Her tasks stand among the real ones (`ProposedTasks`).
 */
export function TaskMilaBar({
  eventId,
  state,
  tasksShown,
}: {
  eventId: string;
  state: AiEventState;
  /** Whether her tasks are in view: the filters leave them out. */
  tasksShown: boolean;
}) {
  const t = useTranslations('mila');
  useAiLive(eventId);
  const run = milaRunStatus(state.runs, ['task_suggestions']);
  const thinking = run.status === 'thinking';
  const proposals = taskProposals(state.suggestions);
  useMarkSuggestionsSeen(eventId, proposals.onScreen(tasksShown));
  useScrollToMilaProposal();

  const count = proposals.tasks.length;
  const message = thinking
    ? t('tasks.bar.thinking')
    : count > 0
      ? t('tasks.bar.suggestions', { count })
      : t('tasks.bar.idle');
  const detail = count > 0 ? t('common.suggestionsDetail') : t('tasks.bar.detail');

  return (
    <>
      <MilaBar
        status={run.status}
        failureReason={run.failureReason}
        message={message}
        detail={detail}
        actions={
          <>
            <AddAllTasks eventId={eventId} suggestions={proposals.tasks} />
            <TaskMilaActions eventId={eventId} thinking={thinking} />
          </>
        }
      />
      <MilaTaskCards
        eventId={eventId}
        questions={proposals.questions}
        updates={proposals.updates}
      />
    </>
  );
}
