import type { AiSuggestion } from '@/api/generated/types.gen';
import type { EventUpdateSuggestion, QuestionSuggestion, TaskSuggestion } from './schemas';

/**
 * Mila's open proposals about an event's tasks: the tasks themselves stand among the real ones,
 * her questions and values for empty event fields are cards above them.
 */
export function taskProposals(suggestions: AiSuggestion[]) {
  const tasks = suggestions.filter((s): s is TaskSuggestion => s.kind === 'task_suggestion');
  const questions = suggestions.filter((s): s is QuestionSuggestion => s.kind === 'question');
  const updates = suggestions.filter((s): s is EventUpdateSuggestion => s.kind === 'update_event');
  return {
    tasks,
    questions,
    updates,
    /** What is on screen now: her tasks are left out of a filtered view, the cards always show. */
    onScreen: (tasksShown: boolean): AiSuggestion[] => [
      ...questions,
      ...updates,
      ...(tasksShown ? tasks : []),
    ],
  };
}
