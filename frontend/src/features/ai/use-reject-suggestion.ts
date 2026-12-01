'use client';

import { useAction } from 'next-safe-action/hooks';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { rejectSuggestion } from '@/server/ai/actions';

/**
 * "Niet nodig" on one of Mila's proposals (also "Overslaan" on a question, "Verbergen" on an
 * insight). Pass `executeAsync` to MilaDecisionButtons, which shows it busy.
 */
export function useRejectSuggestion(eventId: string, suggestionId: string) {
  const feedback = useActionFeedback();
  return useAction(rejectSuggestion.bind(null, eventId, suggestionId), feedback);
}
