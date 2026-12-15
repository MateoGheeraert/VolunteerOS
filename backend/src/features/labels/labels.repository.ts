import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Database, DbExecutor } from '../../db/database.js';
import { label, type LabelRow } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import type { CreateLabelInput, UpdateLabelInput } from './labels.schemas.js';

/**
 * Data access for an event's labels. Callers pass an already authorized event. Reads skip
 * soft-deleted rows.
 */
@Injectable()
export class LabelsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Live labels of the given events (already authorized), by name. */
  async list(eventIds: string[]): Promise<LabelRow[]> {
    if (eventIds.length === 0) return [];
    return this.db
      .select()
      .from(label)
      .where(and(inArray(label.eventId, eventIds), notDeleted(label)))
      .orderBy(asc(sql`lower(${label.name})`));
  }

  async find(
    eventId: string,
    labelId: string,
    db: DbExecutor = this.db,
  ): Promise<LabelRow | undefined> {
    const [row] = await db
      .select()
      .from(label)
      .where(and(eq(label.id, labelId), eq(label.eventId, eventId), notDeleted(label)))
      .limit(1);
    return row;
  }

  async insert(tx: DbExecutor, eventId: string, input: CreateLabelInput): Promise<LabelRow> {
    const [created] = await tx
      .insert(label)
      .values({ eventId, name: input.name, color: input.color })
      .returning();
    return created!;
  }

  async update(
    tx: DbExecutor,
    labelId: string,
    patch: UpdateLabelInput & { deletedAt?: Date },
  ): Promise<LabelRow> {
    const [updated] = await tx
      .update(label)
      .set(patch)
      .where(and(eq(label.id, labelId), notDeleted(label)))
      .returning();
    return updated!;
  }
}
