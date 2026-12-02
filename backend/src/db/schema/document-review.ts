import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { DocumentReviewResult } from '../../ai/ai.types.js';
import { organization, user } from './auth.js';
import { event } from './events.js';
import { upload } from './uploads.js';

/** Which event a source document describes: the one being set up, or one before it. */
export const sourceSubjectEnum = pgEnum('source_subject', ['this_event', 'earlier_event']);
export type SourceSubject = (typeof sourceSubjectEnum.enumValues)[number];

const createdAt = timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/**
 * What an organizer gave Mila to set an event up from (docs/info.md §7.12). One per event, made
 * right after the event. It ends when an organizer finishes the review: `finished_at`.
 */
export const documentReview = pgTable(
  'document_review',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    /** What the organizer added in words ("dit is een eerste vergadering"). */
    context: text('context'),
    /** What the last run found next to its proposals; null until one read the documents. */
    result: jsonb('result').$type<DocumentReviewResult>(),
    createdByUserId: text('created_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt,
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    finishedByUserId: text('finished_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [uniqueIndex('document_review_event_uidx').on(t.eventId)],
);

/** A file of a review: one of the event's own files, which stays there whatever happens. */
export const documentReviewSource = pgTable(
  'document_review_source',
  {
    uploadId: uuid('upload_id')
      .primaryKey()
      .references(() => upload.id, { onDelete: 'cascade' }),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => documentReview.id, { onDelete: 'cascade' }),
    subject: sourceSubjectEnum('subject').notNull(),
    /** The order the organizer gave them in, from 0. */
    position: integer('position').notNull(),
  },
  (t) => [index('document_review_source_review_idx').on(t.reviewId)],
);

export type DocumentReviewRow = typeof documentReview.$inferSelect;
export type DocumentReviewSourceRow = typeof documentReviewSource.$inferSelect;
