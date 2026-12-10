import { and, asc, eq } from 'drizzle-orm';
import type { DbExecutor } from '../../db/database.js';
import { label } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';

/** An event's labels, by name: what Mila may put on what she proposes. */
export function listEventLabels(db: DbExecutor, eventId: string) {
  return db
    .select({ id: label.id, name: label.name })
    .from(label)
    .where(and(eq(label.eventId, eventId), notDeleted(label)))
    .orderBy(asc(label.name));
}

/** Lower-cased, trimmed name → id: what `labelIdsFor` looks names up in. */
export const labelIdsByName = (labels: readonly { id: string; name: string }[]) =>
  new Map(labels.map((row) => [row.name.trim().toLowerCase(), row.id]));

/** The labels the model named that the event has, as ids: lower-cased name → id. */
export function labelIdsFor(
  names: readonly string[],
  idsByName: ReadonlyMap<string, string>,
): string[] {
  return [
    ...new Set(
      names.flatMap((name) => {
        const id = idsByName.get(name.trim().toLowerCase());
        return id ? [id] : [];
      }),
    ),
  ].slice(0, 20);
}

/** The prompt's line listing an event's labels. */
export const labelsLine = (names: readonly string[]) =>
  names.length > 0 ? `Labels of this event: ${names.join(', ')}` : 'Labels: none';
