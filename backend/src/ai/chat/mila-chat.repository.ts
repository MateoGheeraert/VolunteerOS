import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import type { Database, DbExecutor } from '../../db/database.js';
import {
  activityLog,
  budgetEntry,
  event,
  milaConversation,
  milaMessage,
  task,
  type MilaConversationRow,
  type MilaMessageRow,
  type NewMilaMessageRow,
} from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';

/** Whose conversation: an organizer's own, on one event of their organization. */
export interface ConversationOwner {
  organizationId: string;
  eventId: string;
  userId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How much of an event's history Mila reads at once. */
const ACTIVITY_LIMIT = 50;

/**
 * Mila's conversations and messages. Every read of a conversation is scoped to its organization,
 * event and owner: nobody reads another organizer's conversation.
 */
@Injectable()
export class MilaChatRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  listConversations(owner: ConversationOwner): Promise<MilaConversationRow[]> {
    return this.db
      .select()
      .from(milaConversation)
      .where(and(...ownedBy(owner), notDeleted(milaConversation)))
      .orderBy(desc(milaConversation.updatedAt));
  }

  async findConversation(
    owner: ConversationOwner,
    conversationId: string,
    db: DbExecutor = this.db,
  ): Promise<MilaConversationRow | undefined> {
    const [row] = await db
      .select()
      .from(milaConversation)
      .where(
        and(
          eq(milaConversation.id, conversationId),
          ...ownedBy(owner),
          notDeleted(milaConversation),
        ),
      )
      .limit(1);
    return row;
  }

  async createConversation(
    tx: DbExecutor,
    owner: ConversationOwner,
    title: string,
  ): Promise<MilaConversationRow> {
    const [row] = await tx
      .insert(milaConversation)
      .values({ ...owner, title })
      .returning();
    return row as MilaConversationRow;
  }

  async deleteConversation(tx: DbExecutor, conversation: MilaConversationRow): Promise<void> {
    await tx
      .update(milaConversation)
      .set({ deletedAt: new Date() })
      .where(inConversation(conversation));
  }

  async touchConversation(tx: DbExecutor, conversation: MilaConversationRow): Promise<void> {
    await tx
      .update(milaConversation)
      .set({ updatedAt: new Date() })
      .where(inConversation(conversation));
  }

  /** A conversation's messages, oldest first. Pass a conversation found as its owner. */
  listMessages(conversation: MilaConversationRow): Promise<MilaMessageRow[]> {
    return this.db
      .select()
      .from(milaMessage)
      .where(
        and(
          eq(milaMessage.conversationId, conversation.id),
          eq(milaMessage.organizationId, conversation.organizationId),
        ),
      )
      .orderBy(asc(milaMessage.createdAt), asc(milaMessage.role));
  }

  async insertMessage(tx: DbExecutor, values: NewMilaMessageRow): Promise<MilaMessageRow> {
    const [row] = await tx.insert(milaMessage).values(values).returning();
    return row as MilaMessageRow;
  }

  async finishMessage(
    message: MilaMessageRow,
    values: Pick<NewMilaMessageRow, 'status' | 'content' | 'sources' | 'failureReason' | 'model'>,
  ): Promise<MilaMessageRow> {
    const [row] = await this.db
      .update(milaMessage)
      .set(values)
      .where(
        and(eq(milaMessage.id, message.id), eq(milaMessage.organizationId, message.organizationId)),
      )
      .returning();
    return row as MilaMessageRow;
  }

  /**
   * Turns in the organization since `since`, deleted conversations included: her answers, as
   * each question gets one. Questions refused for the limit don't count, or asking again while
   * refused would keep the organization out longer than an hour.
   */
  async countTurnsSince(organizationId: string, since: Date): Promise<number> {
    const [row] = await this.db
      .select({ turns: count() })
      .from(milaMessage)
      .where(
        and(
          eq(milaMessage.organizationId, organizationId),
          eq(milaMessage.role, 'assistant'),
          gte(milaMessage.createdAt, since),
          sql`${milaMessage.failureReason} is distinct from 'rate_limited'`,
        ),
      );
    return row?.turns ?? 0;
  }

  /** The organization's live events, as links of their edition chains. */
  listEditions(organizationId: string) {
    return this.db
      .select({
        id: event.id,
        name: event.name,
        startsAt: event.startsAt,
        status: event.status,
        previousEditionId: event.previousEditionId,
      })
      .from(event)
      .where(and(eq(event.organizationId, organizationId), notDeleted(event)));
  }

  /**
   * An event's latest activity, newest first, without the changed values. With the titles of the
   * tasks and budget lines it is about, so Mila can say which one.
   */
  async listActivity(organizationId: string, eventId: string) {
    const entries = await this.db
      .select({
        id: activityLog.id,
        action: activityLog.action,
        entityType: activityLog.entityType,
        entityId: activityLog.entityId,
        actorType: activityLog.actorType,
        createdAt: activityLog.createdAt,
      })
      .from(activityLog)
      .where(
        and(
          eq(activityLog.organizationId, organizationId),
          eq(activityLog.eventId, eventId),
          // An organizer's conversations with her are their own (docs/info.md §7.13).
          ne(activityLog.entityType, 'mila_conversation'),
        ),
      )
      .orderBy(desc(activityLog.createdAt))
      .limit(ACTIVITY_LIMIT);
    // `entity_id` is text: user ids are no uuids, and would fail against the uuid columns.
    const ids = [...new Set(entries.map((entry) => entry.entityId))].filter((id) => UUID.test(id));
    const titles = new Map<string, string>();
    if (ids.length > 0) {
      // A deleted one goes without its title.
      const [tasks, lines] = await Promise.all([
        this.db
          .select({ id: task.id, title: task.title })
          .from(task)
          .where(and(eq(task.eventId, eventId), inArray(task.id, ids), notDeleted(task))),
        this.db
          .select({ id: budgetEntry.id, title: budgetEntry.title })
          .from(budgetEntry)
          .where(
            and(
              eq(budgetEntry.eventId, eventId),
              inArray(budgetEntry.id, ids),
              notDeleted(budgetEntry),
            ),
          ),
      ]);
      for (const row of [...tasks, ...lines]) titles.set(row.id, row.title);
    }
    return { entries, titles };
  }
}

const inConversation = (conversation: MilaConversationRow) =>
  and(
    eq(milaConversation.id, conversation.id),
    eq(milaConversation.organizationId, conversation.organizationId),
  );

const ownedBy = (owner: ConversationOwner) => [
  eq(milaConversation.organizationId, owner.organizationId),
  eq(milaConversation.eventId, owner.eventId),
  eq(milaConversation.userId, owner.userId),
];
