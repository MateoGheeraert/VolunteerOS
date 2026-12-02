import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database, DbExecutor } from '../../db/database.js';
import { documentReviewResultSchema, type DocumentReviewResult } from '../ai.types.js';
import type { Existing } from './document-review-finish.js';
import {
  budgetEntry,
  documentReview,
  documentReviewSource,
  eventUpload,
  member,
  supplier,
  task,
  team,
  upload,
  user,
  type DocumentReviewRow,
  type SourceSubject,
  type UploadRow,
} from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';

/** A file of a review, deleted ones included: the review still has to say so. */
export interface ReviewSource {
  upload: UploadRow;
  subject: SourceSubject;
}

/** Data access for document reviews, scoped to an event the caller was authorized for. */
@Injectable()
export class DocumentReviewRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async find(eventId: string, db: DbExecutor = this.db): Promise<DocumentReviewRow | undefined> {
    const [row] = await db
      .select()
      .from(documentReview)
      .where(eq(documentReview.eventId, eventId))
      .limit(1);
    return row;
  }

  /** The review, locked until the transaction ends. */
  async lock(tx: DbExecutor, eventId: string): Promise<DocumentReviewRow | undefined> {
    const [row] = await tx
      .select()
      .from(documentReview)
      .where(eq(documentReview.eventId, eventId))
      .for('update')
      .limit(1);
    return row;
  }

  async setResult(db: DbExecutor, reviewId: string, result: DocumentReviewResult): Promise<void> {
    await db
      .update(documentReview)
      .set({ result: documentReviewResultSchema.parse(result) })
      .where(eq(documentReview.id, reviewId));
  }

  /** Marks the review finished. */
  async finish(tx: DbExecutor, reviewId: string, userId: string): Promise<DocumentReviewRow> {
    const [row] = await tx
      .update(documentReview)
      .set({ finishedAt: new Date(), finishedByUserId: userId })
      .where(eq(documentReview.id, reviewId))
      .returning();
    return row!;
  }

  /** The event's review, or undefined when it has one already. */
  async insert(
    tx: DbExecutor,
    values: Pick<DocumentReviewRow, 'organizationId' | 'eventId' | 'context' | 'createdByUserId'>,
    sources: { uploadId: string; subject: SourceSubject }[],
  ): Promise<DocumentReviewRow | undefined> {
    const [row] = await tx.insert(documentReview).values(values).onConflictDoNothing().returning();
    if (!row) return undefined;
    await tx
      .insert(documentReviewSource)
      .values(sources.map((source, position) => ({ ...source, position, reviewId: row.id })));
    return row;
  }

  /** Those of the uploads that are ready files of the event itself. */
  async findEventFiles(
    organizationId: string,
    eventId: string,
    uploadIds: string[],
  ): Promise<UploadRow[]> {
    const rows = await this.db
      .select({ upload })
      .from(upload)
      .innerJoin(eventUpload, eq(eventUpload.uploadId, upload.id))
      .where(
        and(
          eq(upload.organizationId, organizationId),
          eq(eventUpload.eventId, eventId),
          eq(upload.status, 'ready'),
          inArray(upload.id, uploadIds),
          notDeleted(upload),
        ),
      );
    return rows.map((row) => row.upload);
  }

  /** What the event and the organization have now: a proposal never repeats it. */
  async existing(db: DbExecutor, organizationId: string, eventId: string): Promise<Existing> {
    const tasks = await db
      .select({ title: task.title })
      .from(task)
      .where(and(eq(task.eventId, eventId), notDeleted(task)));
    const teams = await db
      .select({ name: team.name })
      .from(team)
      .where(and(eq(team.eventId, eventId), notDeleted(team)));
    const budgetLines = await db
      .select({ type: budgetEntry.type, title: budgetEntry.title })
      .from(budgetEntry)
      .where(and(eq(budgetEntry.eventId, eventId), notDeleted(budgetEntry)));
    const suppliers = await db
      .select({ id: supplier.id, name: supplier.name, archivedAt: supplier.archivedAt })
      .from(supplier)
      .where(and(eq(supplier.organizationId, organizationId), notDeleted(supplier)));
    return {
      taskTitles: tasks.map(({ title }) => title),
      teamNames: teams.map(({ name }) => name),
      budgetLines,
      suppliers: suppliers.map(({ id, name, archivedAt }) => ({
        id,
        name,
        archived: archivedAt !== null,
      })),
    };
  }

  /** The organization's members by name, to match the people the documents name. */
  members(organizationId: string): Promise<{ userId: string; name: string }[]> {
    return this.db
      .select({ userId: user.id, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, organizationId))
      .orderBy(asc(user.name));
  }

  async isMember(db: DbExecutor, organizationId: string, userId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
      .limit(1);
    return row !== undefined;
  }

  /**
   * The review's files in the order they were given, deleted ones too: the review says a file
   * was deleted, and the reader refuses it.
   */
  async listSources(reviewId: string, db: DbExecutor = this.db): Promise<ReviewSource[]> {
    return db
      .select({ upload, subject: documentReviewSource.subject })
      .from(documentReviewSource)
      .innerJoin(upload, eq(upload.id, documentReviewSource.uploadId))
      .where(eq(documentReviewSource.reviewId, reviewId))
      .orderBy(asc(documentReviewSource.position));
  }
}
