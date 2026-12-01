import { and, eq } from 'drizzle-orm';
import { brusselsDay } from '../../common/brussels-time.js';
import type { DbExecutor } from '../../db/database.js';
import { event, type EventRow } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';

/** What the runs of every feature share: the event they are about, and why they can't go on. */

/** The organizations are Flemish; a per-organization setting comes later. */
export const OUTPUT_LANGUAGE = 'nl-BE';

/** The run's event was deleted meanwhile: nothing to retry. */
export class EventGoneError extends Error {
  constructor() {
    super('The event no longer exists');
    this.name = 'EventGoneError';
  }
}

/** A run that can't be done (any more), e.g. its preconditions changed: retrying won't help. */
export class RunNotPossibleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunNotPossibleError';
  }
}

/** Another worker has the run now, or it was given up on: this attempt's result is dropped. */
export class RunLostError extends Error {
  constructor() {
    super('The run was taken over or given up on');
    this.name = 'RunLostError';
  }
}

/** The organization's event, unless it was deleted. */
export async function findEvent(
  db: DbExecutor,
  organizationId: string,
  eventId: string,
): Promise<EventRow | undefined> {
  const [row] = await db
    .select()
    .from(event)
    .where(and(eq(event.id, eventId), eq(event.organizationId, organizationId), notDeleted(event)))
    .limit(1);
  return row;
}

/** The event as the prompts describe it. Dates are Brussels calendar days. */
export const eventForPrompt = (row: EventRow) => ({
  id: row.id,
  name: row.name,
  eventType: row.eventType,
  description: row.description,
  location: row.location,
  startDate: brusselsDay(row.startsAt),
  endDate: brusselsDay(row.endsAt),
  expectedAttendance: row.expectedAttendance,
});
