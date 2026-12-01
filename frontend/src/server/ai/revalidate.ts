import 'server-only';
import { revalidatePath } from 'next/cache';

/**
 * What Mila proposes and the organizer accepts changes tasks, the planning, the budget and event
 * fields: refresh every page of the event, and the task list across events.
 */
export function revalidateEvent(eventId: string) {
  revalidatePath(`/events/${eventId}`, 'layout');
  revalidatePath('/tasks');
}
