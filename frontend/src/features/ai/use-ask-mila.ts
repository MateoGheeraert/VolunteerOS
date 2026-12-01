'use client';

import { useAction } from 'next-safe-action/hooks';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import type { requestBudgetReview } from '@/server/ai/actions';

/** Any action that takes the event and an instruction: they all have the same type. */
type AskAction = typeof requestBudgetReview;

/**
 * Sends what was asked in a MilaAskDialog, and closes it when the request went through.
 */
export function useAskMila(
  request: AskAction,
  eventId: string,
  onOpenChange: (open: boolean) => void,
) {
  const feedback = useActionFeedback();
  const { execute, isPending } = useAction(request.bind(null, eventId), {
    ...feedback,
    onSuccess: () => {
      onOpenChange(false);
      feedback.onSuccess();
    },
  });
  return { asking: isPending, onAsk: (instruction: string) => execute({ instruction }) };
}
