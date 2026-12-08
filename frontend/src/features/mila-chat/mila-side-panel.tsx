'use client';

import type { AiEventState } from '@/api/generated/types.gen';
import { useAiLive } from '@/features/ai/use-ai-live';
import type { ManagerTasksContext } from '@/features/tasks/manager-tasks-context';
import { AskMilaPanel } from '@/features/tasks/mila/ask-mila-panel';

/**
 * Beside her chat: her helpers, questions and proposals for the tasks, as "Vraag Mila" showed
 * them before the chat. Keeps the page live, so they follow her runs.
 */
export function MilaSidePanel({
  state,
  tasks,
}: {
  state: AiEventState;
  tasks: ManagerTasksContext;
}) {
  useAiLive(tasks.event.id);
  return <AskMilaPanel state={state} tasks={tasks} className="lg:max-h-[80vh]" />;
}
