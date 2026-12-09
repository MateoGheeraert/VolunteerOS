import 'server-only';
import { cache } from 'react';
import {
  aiEventControllerState,
  aiOrganizationControllerListMemory,
  aiOrganizationControllerUsageSummary,
  documentReviewAvailabilityControllerAvailability,
  documentReviewControllerGet,
  milaChatControllerGet,
  milaChatControllerList,
} from '@/api/generated';
import { milaShows } from '@/features/ai/mila-gate';
import { canManageEvent, getEvent } from '../events/queries';
import { ApiError } from '../api-errors';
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

/**
 * Whether Mila shows on an event, for a route handler (the sidebar's tab): any problem (no
 * session, an event of another organization) is simply no.
 */
export async function milaShowsOn(eventId: string): Promise<boolean> {
  try {
    return (await getMilaState(eventId)) !== null;
  } catch {
    return false;
  }
}

/** The caller's own conversations with Mila on the event, latest first. */
export const listMilaConversations = (eventId: string) =>
  query(milaChatControllerList({ path: { eventId } }));

/** One of the caller's conversations with its messages. Someone else's → not found. */
export const getMilaConversation = (eventId: string, conversationId: string) =>
  query(milaChatControllerGet({ path: { eventId, conversationId } }));

/** Whether a new event can be set up from documents: AI and file storage are on. */
export const documentsAvailable = async () =>
  (await query(documentReviewAvailabilityControllerAvailability())).available;

/** The review of the documents the event was created with. 404 → not found. */
export const getDocumentReview = cache((eventId: string) =>
  query(documentReviewControllerGet({ path: { eventId } })),
);

/**
 * The same for the overview, where most events have none: null without one, and for who doesn't
 * manage the event or where Mila doesn't show.
 */
export async function findDocumentReview(eventId: string) {
  if (!(await getMilaState(eventId))) return null;
  try {
    return await getDocumentReview(eventId);
  } catch (error) {
    // query() turns a 404 into Next's not-found signal, which carries this digest.
    if (isNotFound(error) || (error instanceof ApiError && error.status === 404)) return null;
    throw error;
  }
}

const isNotFound = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'digest' in error &&
  String((error as { digest: unknown }).digest).startsWith('NEXT_HTTP_ERROR_FALLBACK;404');

/** Everything the agent remembers about the organization. Owners and admins. */
export const listAiMemory = () => query(aiOrganizationControllerListMemory());

/** This month's AI spend and the cap. Owners only. */
export const getAiUsage = () => query(aiOrganizationControllerUsageSummary());
