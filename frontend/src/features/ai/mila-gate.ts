import type { Event } from '@/api/generated/types.gen';

/**
 * Whether Mila shows on an event at all: her bar, hints, proposals and every button that asks her
 * something or decides on what she proposes. Every page goes through this (`getMilaState`).
 */
export const milaShows = ({
  aiEnabled,
  canManage,
  eventStatus,
}: {
  aiEnabled: boolean;
  canManage: boolean;
  eventStatus: Event['status'];
}): boolean => aiEnabled && canManage && eventStatus !== 'archived';
