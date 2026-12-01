'use client';

import { useTranslations } from 'next-intl';
import type { AiEventState } from '@/api/generated/types.gen';
import { MilaFailure, MilaPanel, MilaThinking } from '@/components/mila';
import { milaRunStatus } from '@/features/ai/mila-run';
import { useMarkSuggestionsSeen } from '@/features/ai/use-mark-suggestions-seen';
import type { ManagerTasksContext } from '../manager-tasks-context';
import { TasksProvider } from '../tasks-context';
import { MilaTaskCards } from './mila-cards';
import { taskProposals } from './proposals';
import { AddAllTasks, ProposedTasks } from './proposed-tasks';
import { TaskMilaActions } from './task-mila-actions';

/**
 * Mila in full, for the people who manage the event: her two task helpers and everything she
 * proposes about the tasks, in a box that scrolls on its own. Opened from "Vraag Mila" on the
 * overview, which keeps the page live.
 */
export function AskMilaPanel({
  state,
  tasks,
  className,
}: {
  state: AiEventState;
  tasks: ManagerTasksContext;
  className?: string;
}) {
  const t = useTranslations('mila');
  const eventId = tasks.event.id;
  const run = milaRunStatus(state.runs, ['task_suggestions']);
  const thinking = run.status === 'thinking';
  const failed = run.status === 'failed';
  const proposals = taskProposals(state.suggestions);
  const all = proposals.onScreen(true);
  useMarkSuggestionsSeen(eventId, all);

  return (
    <TasksProvider value={tasks}>
      <MilaPanel subtitle={t('tasks.subtitle')} thinking={thinking} className={className}>
        <div className="flex flex-wrap gap-2">
          <AddAllTasks eventId={eventId} suggestions={proposals.tasks} />
          <TaskMilaActions eventId={eventId} thinking={thinking} />
        </div>
        {thinking && <MilaThinking>{t('tasks.bar.thinking')}</MilaThinking>}
        {!thinking && (failed || all.length === 0) && (
          <p className="text-sm text-mila-ink/75">
            {failed ? <MilaFailure reason={run.failureReason} /> : t('tasks.empty')}
          </p>
        )}
        {all.length > 0 && (
          <div className="-mx-1 flex max-h-[34rem] flex-col gap-4 overflow-y-auto px-1 pb-1">
            <MilaTaskCards
              eventId={eventId}
              questions={proposals.questions}
              updates={proposals.updates}
            />
            {proposals.tasks.length > 0 && (
              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-bold text-mila-ink">
                  {t('tasks.taskSuggestionsTitle', { count: proposals.tasks.length })}
                </h3>
                <ul className="flex flex-col gap-3">
                  <ProposedTasks eventId={eventId} suggestions={proposals.tasks} as="li" />
                </ul>
              </section>
            )}
          </div>
        )}
      </MilaPanel>
    </TasksProvider>
  );
}
