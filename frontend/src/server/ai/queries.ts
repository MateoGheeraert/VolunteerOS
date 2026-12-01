import 'server-only';
import { cache } from 'react';
import {
  aiEventControllerState,
  aiOrganizationControllerListMemory,
  aiOrganizationControllerUsageSummary,
  documentReviewAvailabilityControllerAvailability,
} from '@/api/generated';
import { milaShows } from '@/features/ai/mila-gate';
import { canManageEvent, getEvent } from '../events/queries';
import { query } from '../query';

/**
 * Mila on an event: her runs and pending suggestions, or null where she doesn't show. The one gate
 * every page goes through: AI off, someone who doesn't manage the event, an archived event.
 */
export const getMilaState = cache(async (eventId: string) => {
  const [event, canManage] = await Promise.all([getEvent(eventId), canManageEvent(eventId)]);
  const who = { canManage, eventStatus: event.status };
  // Only managers may ask for the state, which says whether AI is on.
  if (!milaShows({ ...who, aiEnabled: true })) return null;
  const state = await query(aiEventControllerState({ path: { eventId } }));
  return milaShows({ ...who, aiEnabled: state.enabled }) ? state : null;
});

/** Whether a new event can be set up from documents: AI and file storage are on. */
export const documentsAvailable = async () =>
  (await query(documentReviewAvailabilityControllerAvailability())).available;

/** Everything the agent remembers about the organization. Owners and admins. */
export const listAiMemory = () => query(aiOrganizationControllerListMemory());

/** This month's AI spend and the cap. Owners only. */
export const getAiUsage = () => query(aiOrganizationControllerUsageSummary());
