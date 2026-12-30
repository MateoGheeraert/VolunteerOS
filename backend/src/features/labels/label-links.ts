import { BadRequestException } from '@nestjs/common';
import { and, asc, count, eq, inArray, notInArray, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../../db/database.js';
import {
  budgetEntry,
  budgetEntryLabelLink,
  label,
  task,
  taskLabelLink,
} from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';

/**
 * Which items carry an event's labels, in one place: tasks (`task_label_link`) and budget entries
 * (`budget_entry_label_link`). A link is soft-deleted when its label is taken off, so every read
 * here skips removed links and deleted labels. Every write goes through here; a query elsewhere
 * that joins the link tables itself (promotion, the budget review) must skip them too.
 */
export type LabelledKind = 'task' | 'budget_entry';

interface LinkTable {
  table: typeof taskLabelLink | typeof budgetEntryLabelLink;
  /** The link table's item column. */
  itemId: PgColumn;
  /** The labelled item's table. */
  item: typeof task | typeof budgetEntry;
  softDelete: (db: DbExecutor, where: SQL | undefined) => Promise<unknown>;
  insert: (db: DbExecutor, itemId: string, labelIds: string[]) => Promise<unknown>;
  touch: (db: DbExecutor, itemId: string) => Promise<unknown>;
}

const LINKS: Record<LabelledKind, LinkTable> = {
  task: {
    table: taskLabelLink,
    itemId: taskLabelLink.taskId,
    item: task,
    softDelete: (db, where) => db.update(taskLabelLink).set({ deletedAt: new Date() }).where(where),
    insert: (db, taskId, labelIds) =>
      db
        .insert(taskLabelLink)
        .values(labelIds.map((labelId) => ({ taskId, labelId })))
        .onConflictDoNothing({
          target: [taskLabelLink.taskId, taskLabelLink.labelId],
          where: sql`${taskLabelLink.deletedAt} is null`,
        }),
    touch: (db, taskId) =>
      db
        .update(task)
        .set({ updatedAt: new Date() })
        .where(and(eq(task.id, taskId), notDeleted(task))),
  },
  budget_entry: {
    table: budgetEntryLabelLink,
    itemId: budgetEntryLabelLink.budgetEntryId,
    item: budgetEntry,
    softDelete: (db, where) =>
      db.update(budgetEntryLabelLink).set({ deletedAt: new Date() }).where(where),
    insert: (db, budgetEntryId, labelIds) =>
      db
        .insert(budgetEntryLabelLink)
        .values(labelIds.map((labelId) => ({ budgetEntryId, labelId })))
        .onConflictDoNothing({
          target: [budgetEntryLabelLink.budgetEntryId, budgetEntryLabelLink.labelId],
          where: sql`${budgetEntryLabelLink.deletedAt} is null`,
        }),
    touch: (db, budgetEntryId) =>
      db
        .update(budgetEntry)
        .set({ updatedAt: new Date() })
        .where(and(eq(budgetEntry.id, budgetEntryId), notDeleted(budgetEntry))),
  },
};

/** The live links of these items to live labels, each item's in label-name order (any case). */
export async function labelIdsByItem(
  db: DbExecutor,
  kind: LabelledKind,
  itemIds: string[],
): Promise<Map<string, string[]>> {
  const byItem = new Map<string, string[]>(itemIds.map((id) => [id, []]));
  if (itemIds.length === 0) return byItem;
  const { table, itemId } = LINKS[kind];
  const rows = await db
    .select({ itemId, labelId: table.labelId })
    .from(table)
    .innerJoin(label, eq(label.id, table.labelId))
    .where(and(inArray(itemId, itemIds), notDeleted(table), notDeleted(label)))
    .orderBy(asc(sql`lower(${label.name})`));
  for (const row of rows) byItem.get(row.itemId as string)?.push(row.labelId);
  return byItem;
}

/** The item's live label ids, sorted so they compare as a set. */
export async function labelIdsOf(
  db: DbExecutor,
  kind: LabelledKind,
  itemId: string,
): Promise<string[]> {
  const ids = (await labelIdsByItem(db, kind, [itemId])).get(itemId) ?? [];
  return ids.sort();
}

/**
 * Makes `labelIds` the item's labels, in the caller's transaction: 400 for one that is not a live
 * label of the event, duplicates dropped. A change marks the item as updated (labels live in their
 * own table, so clients see it changed). `undefined` leaves the labels as they are.
 * Returns the sorted label ids before and after, for the activity log.
 */
export async function replaceLabels(
  tx: DbExecutor,
  eventId: string,
  kind: LabelledKind,
  itemId: string,
  labelIds: string[] | undefined,
): Promise<{ before: string[]; after: string[] }> {
  const before = await labelIdsOf(tx, kind, itemId);
  if (labelIds === undefined) return { before, after: before };
  const after = [...new Set(labelIds)].sort();
  await assertEventLabels(tx, eventId, after);
  if (after.join() === before.join()) return { before, after };

  const links = LINKS[kind];
  await links.softDelete(
    tx,
    and(
      eq(links.itemId, itemId),
      notDeleted(links.table),
      after.length > 0 ? notInArray(links.table.labelId, after) : undefined,
    ),
  );
  if (after.length > 0) await links.insert(tx, itemId, after);
  await links.touch(tx, itemId);
  return { before, after };
}

/** How many live tasks and budget entries carry the label. */
export async function labelUsage(
  db: DbExecutor,
  labelId: string,
): Promise<{ tasks: number; budgetEntries: number }> {
  const usage = async (kind: LabelledKind) => {
    const { table, itemId, item } = LINKS[kind];
    const [row] = await db
      .select({ n: count() })
      .from(table)
      .innerJoin(item, eq(item.id, itemId))
      .where(and(eq(table.labelId, labelId), notDeleted(table), notDeleted(item)));
    return row?.n ?? 0;
  };
  return { tasks: await usage('task'), budgetEntries: await usage('budget_entry') };
}

/** Takes the label off everything that carries it. */
export async function unlinkLabel(tx: DbExecutor, labelId: string): Promise<void> {
  for (const links of Object.values(LINKS)) {
    await links.softDelete(tx, and(eq(links.table.labelId, labelId), notDeleted(links.table)));
  }
}

async function assertEventLabels(db: DbExecutor, eventId: string, labelIds: string[]) {
  if (labelIds.length === 0) return;
  const [row] = await db
    .select({ n: count() })
    .from(label)
    .where(and(eq(label.eventId, eventId), inArray(label.id, labelIds), notDeleted(label)));
  if (row!.n !== labelIds.length) throw new BadRequestException('labelIds: unknown label');
}
