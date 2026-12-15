import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, eq, inArray, or, sql } from 'drizzle-orm';
import { brusselsClock, brusselsDay } from '../../common/brussels-time.js';
import type { Database, DbExecutor } from '../../db/database.js';
import {
  aiSuggestion,
  assignment,
  budgetEntry,
  budgetEntryLabelLink,
  budgetEntryUpload,
  event,
  eventUpload,
  label,
  member,
  shift,
  supplier,
  task,
  taskLabelLink,
  taskUpload,
  team,
  upload,
  user,
} from '../../db/schema/index.js';
import type { PgSelect, PgTable } from 'drizzle-orm/pg-core';
import { notDeleted } from '../../db/soft-delete.js';
import type { ChangeItemType, ChangeValue } from './change-fields.js';
import type { NameContext } from './change-rules.js';

/** An item as a change sees it: its name for the organizer, and its fields' canonical values. */
export interface ItemSnapshot {
  name: string;
  values: Record<string, ChangeValue>;
}

/** Where the item lives: the event of the chat, in its organization. */
export interface ChangeScope {
  organizationId: string;
  eventId: string;
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);
const sorted = (ids: string[]) => [...ids].sort();

const shortDay = new Intl.DateTimeFormat('nl-BE', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** A shift's name for the organizer: its team, day and time ("Bar za 20 dec 18:00"). */
export const shiftName = (teamName: string, startsAt: Date) =>
  `${teamName} ${shortDay.format(new Date(`${brusselsDay(startsAt)}T00:00:00Z`))} ${brusselsClock(startsAt)}`;

/**
 * The reads Mila's changes need (docs/info.md §7.13 "Changing items"): what an item holds now, the
 * names the organizer reads instead of ids, and what goes with an item that is removed. Every read
 * is scoped to the event of the chat and its organization, and skips what was deleted.
 */
@Injectable()
export class MilaChangesRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** What the item holds now; undefined when it is gone or not of this event. */
  async snapshot(
    scope: ChangeScope,
    type: ChangeItemType,
    id: string,
    db: DbExecutor = this.db,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<ItemSnapshot | undefined> {
    const { organizationId, eventId } = scope;
    // On accept the item's row is locked until the change is made, so nothing moves in between.
    const locked = <Q extends PgSelect>(query: Q, of?: PgTable): Q =>
      lock ? (query.for('update', of ? { of } : undefined) as Q) : query;
    switch (type) {
      case 'event': {
        const [row] = await locked(
          db
            .select()
            .from(event)
            .where(
              and(eq(event.id, id), eq(event.organizationId, organizationId), notDeleted(event)),
            )
            .$dynamic(),
        );
        if (!row || row.id !== eventId) return undefined;
        return {
          name: row.name,
          values: {
            name: row.name,
            eventType: row.eventType,
            description: row.description,
            location: row.location,
            startsAt: iso(row.startsAt),
            endsAt: iso(row.endsAt),
            setupStartsAt: iso(row.setupStartsAt),
            teardownEndsAt: iso(row.teardownEndsAt),
            expectedAttendance: row.expectedAttendance,
            actualAttendance: row.actualAttendance,
            retrospective: row.retrospective,
          },
        };
      }
      case 'task': {
        const [row] = await locked(
          db
            .select()
            .from(task)
            .where(and(eq(task.id, id), eq(task.eventId, eventId), notDeleted(task)))
            .$dynamic(),
        );
        if (!row) return undefined;
        const links = await db
          .select({ labelId: taskLabelLink.labelId })
          .from(taskLabelLink)
          .innerJoin(label, eq(label.id, taskLabelLink.labelId))
          .where(and(eq(taskLabelLink.taskId, id), notDeleted(taskLabelLink), notDeleted(label)));
        return {
          name: row.title,
          values: {
            title: row.title,
            description: row.description,
            status: row.status,
            priority: row.priority,
            dueDate: row.dueDate,
            assignee: row.assigneeUserId
              ? `user:${row.assigneeUserId}`
              : row.assigneeName
                ? `name:${row.assigneeName}`
                : null,
            labelIds: sorted(links.map((link) => link.labelId)),
          },
        };
      }
      case 'budget_entry': {
        const [row] = await locked(
          db
            .select()
            .from(budgetEntry)
            .where(
              and(
                eq(budgetEntry.id, id),
                eq(budgetEntry.eventId, eventId),
                notDeleted(budgetEntry),
              ),
            )
            .$dynamic(),
        );
        if (!row) return undefined;
        const links = await db
          .select({ labelId: budgetEntryLabelLink.labelId })
          .from(budgetEntryLabelLink)
          .innerJoin(label, eq(label.id, budgetEntryLabelLink.labelId))
          .where(
            and(
              eq(budgetEntryLabelLink.budgetEntryId, id),
              notDeleted(budgetEntryLabelLink),
              notDeleted(label),
            ),
          );
        return {
          name: row.title,
          values: {
            type: row.type,
            title: row.title,
            estimated: row.estimatedCents,
            actual: row.actualCents,
            notes: row.notes,
            taskId: row.taskId,
            supplierId: row.supplierId,
            labelIds: sorted(links.map((link) => link.labelId)),
          },
        };
      }
      case 'team': {
        const [row] = await locked(
          db
            .select()
            .from(team)
            .where(and(eq(team.id, id), eq(team.eventId, eventId), notDeleted(team)))
            .$dynamic(),
        );
        if (!row) return undefined;
        return {
          name: row.name,
          values: {
            name: row.name,
            description: row.description,
            defaultMeetingPoint: row.defaultMeetingPoint,
          },
        };
      }
      case 'shift': {
        const [row] = await locked(
          db
            .select({ shift, teamName: team.name })
            .from(shift)
            .innerJoin(team, eq(team.id, shift.teamId))
            .where(and(eq(shift.id, id), eq(shift.eventId, eventId), notDeleted(shift)))
            .$dynamic(),
          shift,
        );
        if (!row) return undefined;
        return {
          name: shiftName(row.teamName, row.shift.startsAt),
          values: {
            teamId: row.shift.teamId,
            startsAt: iso(row.shift.startsAt),
            endsAt: iso(row.shift.endsAt),
            capacity: row.shift.capacity,
            meetingPoint: row.shift.meetingPoint,
          },
        };
      }
      case 'supplier': {
        const [row] = await locked(
          db
            .select()
            .from(supplier)
            .where(
              and(
                eq(supplier.id, id),
                eq(supplier.organizationId, organizationId),
                notDeleted(supplier),
              ),
            )
            .$dynamic(),
        );
        if (!row) return undefined;
        return {
          name: row.name,
          values: {
            name: row.name,
            category: row.category,
            contactName: row.contactName,
            email: row.email,
            phone: row.phone,
            website: row.website,
            notes: row.notes,
          },
        };
      }
      case 'label': {
        const [row] = await locked(
          db
            .select()
            .from(label)
            .where(and(eq(label.id, id), eq(label.eventId, eventId), notDeleted(label)))
            .$dynamic(),
        );
        if (!row) return undefined;
        return { name: row.name, values: { name: row.name, color: row.color } };
      }
      case 'upload': {
        // A file of the event, or on one of its tasks or budget lines, as get_files lists them.
        const [row] = await locked(
          db
            .select({ name: upload.name })
            .from(upload)
            .leftJoin(eventUpload, eq(eventUpload.uploadId, upload.id))
            .leftJoin(taskUpload, eq(taskUpload.uploadId, upload.id))
            .leftJoin(task, and(eq(task.id, taskUpload.taskId), notDeleted(task)))
            .leftJoin(budgetEntryUpload, eq(budgetEntryUpload.uploadId, upload.id))
            .leftJoin(
              budgetEntry,
              and(eq(budgetEntry.id, budgetEntryUpload.budgetEntryId), notDeleted(budgetEntry)),
            )
            .where(
              and(
                eq(upload.id, id),
                eq(upload.organizationId, organizationId),
                notDeleted(upload),
                or(
                  eq(eventUpload.eventId, eventId),
                  eq(task.eventId, eventId),
                  eq(budgetEntry.eventId, eventId),
                ),
              ),
            )
            .limit(1)
            .$dynamic(),
          upload,
        );
        if (!row) return undefined;
        return { name: row.name, values: { name: row.name } };
      }
    }
  }

  /** The event's labels, for label names in Mila's words. */
  listLabels(eventId: string): Promise<{ id: string; name: string }[]> {
    return this.db
      .select({ id: label.id, name: label.name })
      .from(label)
      .where(and(eq(label.eventId, eventId), notDeleted(label)))
      .orderBy(asc(label.name));
  }

  /** The organization's members, who a task can be given to by name. */
  listMembers(organizationId: string): Promise<{ userId: string; name: string }[]> {
    return this.db
      .select({ userId: member.userId, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, organizationId));
  }

  /**
   * The names the proposals show instead of ids: the event's tasks, teams and labels, the
   * organization's suppliers and members. An event holds few enough to read them all at once.
   */
  async names(scope: ChangeScope): Promise<NameContext> {
    const { organizationId, eventId } = scope;
    const [tasks, suppliers, teams, labels, users] = await Promise.all([
      this.db
        .select({ id: task.id, name: task.title })
        .from(task)
        .where(and(eq(task.eventId, eventId), notDeleted(task))),
      this.db
        .select({ id: supplier.id, name: supplier.name })
        .from(supplier)
        .where(and(eq(supplier.organizationId, organizationId), notDeleted(supplier))),
      this.db
        .select({ id: team.id, name: team.name })
        .from(team)
        .where(and(eq(team.eventId, eventId), notDeleted(team))),
      this.listLabels(eventId),
      this.listMembers(organizationId).then((rows) =>
        rows.map((row) => ({ id: row.userId, name: row.name })),
      ),
    ]);
    const byId = (rows: { id: string; name: string }[]) =>
      new Map(rows.map((row) => [row.id, row.name]));
    const lookup = { task: byId(tasks), supplier: byId(suppliers), team: byId(teams) };
    const labelNames = byId(labels);
    const memberNames = byId(users);
    return {
      nameOf: (type, id) => lookup[type].get(id),
      labelName: (id) => labelNames.get(id),
      memberName: (id) => memberNames.get(id),
    };
  }

  /** The pending changes to an item, which go when the item is removed. */
  async pendingChangesTo(tx: DbExecutor, eventId: string, itemId: string): Promise<string[]> {
    const rows = await tx
      .select({ dedupKey: aiSuggestion.dedupKey })
      .from(aiSuggestion)
      .where(
        and(
          eq(aiSuggestion.eventId, eventId),
          eq(aiSuggestion.kind, 'item_change'),
          eq(aiSuggestion.status, 'pending'),
          sql`${aiSuggestion.payload}->>'itemId' = ${itemId}`,
        ),
      );
    return rows.map((row) => row.dedupKey);
  }

  /**
   * What goes with an item when it is removed, in the organizer's words: the budget lines that
   * point to a task, the files on it, the volunteers on a shift.
   */
  async removalNotes(scope: ChangeScope, type: ChangeItemType, id: string): Promise<string[]> {
    const { eventId } = scope;
    const notes: string[] = [];
    const say = (n: number, one: string, many: string) => {
      if (n > 0) notes.push(n === 1 ? one : many.replace('#', String(n)));
    };
    switch (type) {
      case 'task': {
        const [lines] = await this.db
          .select({ n: count() })
          .from(budgetEntry)
          .where(
            and(
              eq(budgetEntry.eventId, eventId),
              eq(budgetEntry.taskId, id),
              notDeleted(budgetEntry),
            ),
          );
        say(
          lines?.n ?? 0,
          '1 begrotingslijn verwijst naar deze taak; ze blijft, zonder taak',
          '# begrotingslijnen verwijzen naar deze taak; ze blijven, zonder taak',
        );
        const [files] = await this.db
          .select({ n: count() })
          .from(taskUpload)
          .innerJoin(upload, eq(upload.id, taskUpload.uploadId))
          .where(and(eq(taskUpload.taskId, id), notDeleted(upload)));
        say(files?.n ?? 0, '1 bestand gaat mee weg', '# bestanden gaan mee weg');
        return notes;
      }
      case 'budget_entry': {
        const [files] = await this.db
          .select({ n: count() })
          .from(budgetEntryUpload)
          .innerJoin(upload, eq(upload.id, budgetEntryUpload.uploadId))
          .where(and(eq(budgetEntryUpload.budgetEntryId, id), notDeleted(upload)));
        say(files?.n ?? 0, '1 bestand gaat mee weg', '# bestanden gaan mee weg');
        return notes;
      }
      case 'shift':
        say(
          await this.volunteersOn(eventId, [id]),
          '1 vrijwilliger staat op deze shift',
          '# vrijwilligers staan op deze shift',
        );
        return notes;
      case 'team': {
        const shifts = await this.db
          .select({ id: shift.id })
          .from(shift)
          .where(and(eq(shift.eventId, eventId), eq(shift.teamId, id), notDeleted(shift)));
        say(
          shifts.length,
          'de shift van dit team gaat mee weg',
          'de # shiften van dit team gaan mee weg',
        );
        say(
          await this.volunteersOn(
            eventId,
            shifts.map((s) => s.id),
          ),
          '1 vrijwilliger staat op die shiften',
          '# vrijwilligers staan op die shiften',
        );
        return notes;
      }
      case 'label': {
        const [tasks] = await this.db
          .select({ n: count() })
          .from(taskLabelLink)
          .innerJoin(task, eq(task.id, taskLabelLink.taskId))
          .where(and(eq(taskLabelLink.labelId, id), notDeleted(taskLabelLink), notDeleted(task)));
        const [lines] = await this.db
          .select({ n: count() })
          .from(budgetEntryLabelLink)
          .innerJoin(budgetEntry, eq(budgetEntry.id, budgetEntryLabelLink.budgetEntryId))
          .where(
            and(
              eq(budgetEntryLabelLink.labelId, id),
              notDeleted(budgetEntryLabelLink),
              notDeleted(budgetEntry),
            ),
          );
        say(
          (tasks?.n ?? 0) + (lines?.n ?? 0),
          '1 item verliest dit label',
          '# items verliezen dit label',
        );
        return notes;
      }
      default:
        return notes;
    }
  }

  /** How many volunteers stand on these shifts, proposed or confirmed. */
  async volunteersOn(eventId: string, shiftIds: string[]): Promise<number> {
    if (shiftIds.length === 0) return 0;
    const [row] = await this.db
      .select({ n: count() })
      .from(assignment)
      .innerJoin(shift, eq(shift.id, assignment.shiftId))
      .where(
        and(
          eq(shift.eventId, eventId),
          inArray(assignment.shiftId, shiftIds),
          notDeleted(assignment),
        ),
      );
    return row?.n ?? 0;
  }
}
