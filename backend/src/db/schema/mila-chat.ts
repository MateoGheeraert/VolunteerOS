import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ChatSource } from '../../ai/chat/chat.types.js';
import { deletedAt } from '../soft-delete.js';
import { aiRun } from './ai.js';
import { organization, user } from './auth.js';
import { event } from './events.js';

const createdAt = timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/**
 * Mila's chat (docs/info.md §7.13).
 *
 * - `mila_conversation`: one organizer's chat with Mila about one event. Only that organizer sees
 *   it. Deleting it is a soft delete: hidden in the app and no longer read by Mila, but kept.
 * - `mila_message`: a turn of the conversation, the organizer's question or Mila's answer. Not a
 *   run (`ai_run`): two managers can chat at the same time. Her model calls are booked in
 *   `ai_usage` under the feature `mila_chat`.
 * - `mila_message_run`: the feature runs an answer started (card 145). Their proposals show under
 *   it as a proposal block; the run itself is booked under its own feature.
 */
export const milaMessageRoleEnum = pgEnum('mila_message_role', ['user', 'assistant']);

/** `answering` while her answer streams; `done` or `failed` after. */
export const milaMessageStatusEnum = pgEnum('mila_message_status', ['answering', 'done', 'failed']);

/**
 * Why an answer failed, shown to the organizer in her words: the run's reasons (`cap_reached`,
 * `unavailable`, `failed`), and the chat's own limits: `rate_limited` (too many turns in the
 * organization this hour), `step_limit` (no answer within the tool steps of one turn).
 */
export const milaTurnFailureEnum = pgEnum('mila_turn_failure', [
  'cap_reached',
  'unavailable',
  'failed',
  'rate_limited',
  'step_limit',
]);

export const milaConversation = pgTable(
  'mila_conversation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    /** The organizer it belongs to; nobody else sees it. */
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The start of the first question, for the list of conversations. */
    title: text('title').notNull(),
    createdAt,
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: deletedAt(),
  },
  (t) => [index('mila_conversation_owner_idx').on(t.eventId, t.userId, t.updatedAt.desc())],
);

export const milaMessage = pgTable(
  'mila_message',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => milaConversation.id, { onDelete: 'cascade' }),
    /** Denormalized for the rate limit per organization. */
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    role: milaMessageRoleEnum('role').notNull(),
    /** The text, with Mila's markers (`[T3]`) to her sources. */
    content: text('content').notNull().default(''),
    /** The records her markers point to; empty for the organizer's questions. */
    sources: jsonb('sources').$type<ChatSource[]>().notNull().default([]),
    status: milaMessageStatusEnum('status').notNull(),
    failureReason: milaTurnFailureEnum('failure_reason'),
    /** The model that answered (`provider:model`); set when an answer is done. */
    model: text('model'),
    createdAt,
  },
  (t) => [
    index('mila_message_conversation_idx').on(t.conversationId, t.createdAt),
    // The hourly turn limit counts her answers.
    index('mila_message_org_turns_idx')
      .on(t.organizationId, t.createdAt)
      .where(sql`${t.role} = 'assistant'`),
    check(
      'mila_message_failure_reason_when_failed',
      sql`(${t.status} = 'failed') = (${t.failureReason} is not null)`,
    ),
  ],
);

export const milaMessageRun = pgTable(
  'mila_message_run',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => milaMessage.id, { onDelete: 'cascade' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => aiRun.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    createdAt,
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.runId] }),
    index('mila_message_run_run_idx').on(t.runId),
  ],
);

export type MilaConversationRow = typeof milaConversation.$inferSelect;
export type MilaMessageRow = typeof milaMessage.$inferSelect;
export type NewMilaMessageRow = typeof milaMessage.$inferInsert;
export type MilaTurnFailure = (typeof milaTurnFailureEnum.enumValues)[number];
