'use client';

import { useAction } from 'next-safe-action/hooks';
import { useEffect } from 'react';
import { markSuggestionsSeen } from '@/server/ai/actions';

/**
 * Pilot metric "shown": reports Mila's proposals the first time they are on screen. Pass only
 * what is visible now (an empty list while a dialog holding them is closed).
 */
export function useMarkSuggestionsSeen(
  eventId: string,
  suggestions: readonly { id: string; seenAt: string | null }[],
) {
  const markSeen = useAction(markSuggestionsSeen.bind(null, eventId));
  const unseen = suggestions
    .filter((s) => s.seenAt === null)
    .map((s) => s.id)
    .join(',');
  useEffect(() => {
    if (unseen) markSeen.execute({ suggestionIds: unseen.split(',') });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per new set of proposals
  }, [unseen]);
}
