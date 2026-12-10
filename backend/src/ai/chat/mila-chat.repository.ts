import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import type { Database, DbExecutor, Transaction } from '../../db/database.js';
import {
  activityLog,
  aiRun,
  aiSuggestion,
  budgetEntry,
  event,
  milaConversation,
  milaMessage,
  milaMessageRun,
  task,
  type AiRunRow,
  type AiSuggestionRow,
  type EventStatus,
  type MilaConversationRow,
  type MilaMessageRow,
  type NewMilaMessageRow,
} from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import { CHAT_LIMITS, staleBefore } from './chat-rules.js';

/** A run an answer started, with what it proposes: a proposal block in the chat. */
export interface ProposalBlockRow {
  messageId: string;
  run: AiRunRow;
  /** Every proposal the run made that is still its own, whatever became of it. */
  proposals: AiSuggestionRow[];
}

/** Whose conversation: an organizer's own, on one event of their organization. */
export interface ConversationOwner {
  organizationId: string;
  eventId: string;
  userId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One link of an edition chain, as Mila's tools and prompt see it. */
export interface EditionRow {
  id: string;
  name: string;
  startsAt: Date;
  status: EventStatus;
  previousEditionId: string | null;
}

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

  /**
   * A conversation's messages, oldest first. Pass a conversation found as its owner. An answer
   * still `answering` long after any turn could have ended was left by a crash or a redeploy: it
   * is stored as failed first, so it neither shows as empty nor holds its question back.
   */
  async listMessages(conversation: MilaConversationRow): Promise<MilaMessageRow[]> {
    await this.db
      .update(milaMessage)
      .set({ status: 'failed', failureReason: 'failed' })
      .where(
        and(
          eq(milaMessage.conversationId, conversation.id),
          eq(milaMessage.organizationId, conversation.organizationId),
          eq(milaMessage.status, 'answering'),
          lt(milaMessage.createdAt, staleBefore(new Date())),
        ),
      );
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

  /** Ties a run to the answer that started it; once, also when she asks for the same run twice. */
  async linkRun(message: MilaMessageRow, runId: string): Promise<void> {
    await this.db
      .insert(milaMessageRun)
      .values({ messageId: message.id, runId, organizationId: message.organizationId })
      .onConflictDoNothing();
  }

  /**
   * The proposal blocks of some answers, in the order she started their runs. A proposal a later
   * run made again belongs to that run's block (its `runId` moved); the document review's
   * proposals never show in the chat.
   */
  async listProposalBlocks(
    organizationId: string,
    messageIds: readonly string[],
  ): Promise<ProposalBlockRow[]> {
    if (messageIds.length === 0) return [];
    const links = await this.db
      .select({ messageId: milaMessageRun.messageId, run: aiRun })
      .from(milaMessageRun)
      .innerJoin(aiRun, eq(aiRun.id, milaMessageRun.runId))
      .where(
        and(
          eq(milaMessageRun.organizationId, organizationId),
          eq(aiRun.organizationId, organizationId),
          inArray(milaMessageRun.messageId, [...messageIds]),
        ),
      )
      .orderBy(asc(milaMessageRun.createdAt));
    if (links.length === 0) return [];
    const proposals = await this.db
      .select()
      .from(aiSuggestion)
      .where(
        and(
          eq(aiSuggestion.organizationId, organizationId),
          inArray(
            aiSuggestion.runId,
            links.map((link) => link.run.id),
          ),
          ne(aiSuggestion.kind, 'document_proposal'),
        ),
      )
      .orderBy(asc(aiSuggestion.createdAt), asc(aiSuggestion.title));
    return links.map((link) => ({
      ...link,
      proposals: proposals.filter((proposal) => proposal.runId === link.run.id),
    }));
  }

  /**
   * Turns in the organization since `since`, deleted conversations included: her answers, as
   * each question gets one. Questions refused for the limit don't count, or asking again while
   * refused would keep the organization out longer than an hour.
   *
   * Pass the transaction that stores the turn: the count waits for the organization's other turns
   * being stored, so questions sent at the same moment can't all slip under the limit.
   */
  async countTurnsSince(tx: Transaction, organizationId: string, since: Date): Promise<number> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`mila_chat:${organizationId}`}))`);
    const [row] = await tx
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

  /**
   * The event and the previous editions it links back to, in one query: only the organization's
   * live events, so the chain stops at a deleted one or one of another organization. `union`
   * (not `union all`) stops a chain whose links go round. The order is up to `editionChain`.
   */
  async listEditionChain(organizationId: string, eventId: string): Promise<EditionRow[]> {
    const live = and(eq(event.organizationId, organizationId), notDeleted(event));
    const { rows } = await this.db.execute<{
      id: string;
      name: string;
      starts_at: Date;
      status: EditionRow['status'];
      previous_edition_id: string | null;
    }>(sql`
      with recursive chain as (
        select ${event.id}, ${event.name}, ${event.startsAt}, ${event.status}, ${event.previousEditionId}
        from ${event} where ${event.id} = ${eventId} and ${live}
        union
        select ${event.id}, ${event.name}, ${event.startsAt}, ${event.status}, ${event.previousEditionId}
        from ${event} join chain on ${event.id} = chain.previous_edition_id
        where ${live}
      )
      select * from chain`);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      startsAt: new Date(row.starts_at),
      status: row.status,
      previousEditionId: row.previous_edition_id,
    }));
  }

  /**
   * An event's latest activity, newest first, without the changed values. With the titles of the
   * tasks and budget lines it is about, so Mila can say which one; of the tasks only those in
   * `visibleTasks` when given (what `TasksService.list` shows someone who doesn't manage the event).
   */
  async listActivity(organizationId: string, eventId: string, visibleTasks?: ReadonlySet<string>) {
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
      .limit(CHAT_LIMITS.activityEntries);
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
      const shown = visibleTasks ? tasks.filter((row) => visibleTasks.has(row.id)) : tasks;
      for (const row of [...shown, ...lines]) titles.set(row.id, row.title);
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
