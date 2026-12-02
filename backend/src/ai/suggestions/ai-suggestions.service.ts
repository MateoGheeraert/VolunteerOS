import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { recordActivity, withSource } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database, Transaction } from '../../db/database.js';
import type { AiSuggestionKind, AiSuggestionRow } from '../../db/schema/index.js';
import { assertWritable } from '../../features/events/event-status.js';
import { EventsService } from '../../features/events/events.service.js';
import { LiveUpdatesService } from '../../jobs/live-updates.service.js';
import {
  aiSuggestionSchema,
  type AcceptEventUpdateInput,
  type AiEventStateDto,
  type AiSuggestionDto,
  type AnswerQuestionInput,
} from '../ai.api-schemas.js';
import { questionPayloadSchema, updateEventPayloadSchema } from '../ai.types.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { eventFieldPatch, normalizeEventFieldValue } from '../event-fields.js';
import { AiRunsService, toRunDto } from '../runs/ai-runs.service.js';
import { AiSuggestionsRepository } from './ai-suggestions.repository.js';

/** Suggestion fields the activity log keeps the values of: none are personal. */
const SUGGESTION_LOGGED_VALUES = ['kind', 'status'] as const;

/** Extra columns a decision may set. */
type DecisionExtra = Partial<Pick<AiSuggestionRow, 'answer'>>;

/** A suggestion that was just accepted: what `apply` needs to make its change. */
export interface AcceptedSuggestion {
  row: AiSuggestionRow;
  /** The organizer, with the suggestion as the source of what they change. */
  scope: OrgContext;
}

/**
 * What organizers do with the agent's suggestions. The agent never changes domain data itself:
 * accepting runs the normal service (tasks, events) as the organizer, with the suggestion recorded
 * as the change's source in the activity log, in the same transaction that marks it accepted.
 * Features accept through `accept`; questions and event updates, which any run may make, are
 * handled here.
 *
 * Routes have already authorized the event for 'manage'.
 */
@Injectable()
export class AiSuggestionsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly suggestions: AiSuggestionsRepository,
    private readonly runs: AiRunsService,
    private readonly availability: AiAvailability,
    private readonly events: EventsService,
    private readonly live: LiveUpdatesService,
  ) {}

  async state(access: EventAccess): Promise<AiEventStateDto> {
    const [runs, pending] = await Promise.all([
      this.runs.latestForEvent(access.event.id),
      this.suggestions.listPending(access.event.id),
    ]);
    return {
      enabled: this.availability.enabled,
      runs: runs.map(toRunDto),
      suggestions: pending.map(toSuggestionDto),
    };
  }

  /**
   * Accepts suggestions of one kind, all or none: each is marked accepted and logged, and `apply`
   * makes its change in the same transaction. 404 for an unknown suggestion, 409 for one that was
   * handled before or on an archived event.
   */
  async accept<Item extends { suggestionId: string }>(
    org: OrgContext,
    access: EventAccess,
    kind: AiSuggestionKind,
    items: Item[],
    apply: (tx: Transaction, item: Item, accepted: AcceptedSuggestion) => Promise<unknown>,
    extra: DecisionExtra = {},
  ): Promise<void> {
    assertWritable(access.event);
    await this.db.transaction(async (tx) => {
      for (const item of items) {
        const row = await this.decide(tx, org, access, item.suggestionId, kind, 'accepted', extra);
        const scope = withSource(org, { type: 'ai_suggestion', id: row.id });
        await apply(tx, item, { row, scope });
      }
      await this.publish(tx, access);
    });
  }

  /** Fills in the proposed event field (as edited), and marks the suggestion accepted. */
  acceptEventUpdate(
    org: OrgContext,
    access: EventAccess,
    suggestionId: string,
    input: AcceptEventUpdateInput,
  ): Promise<void> {
    return this.accept(
      org,
      access,
      'update_event',
      [{ suggestionId }],
      async (tx, _item, { row, scope }) => {
        const payload = updateEventPayloadSchema.parse(row.payload);
        const value = normalizeEventFieldValue(payload.field, input.value ?? payload.value);
        if (value === null) throw new BadRequestException(`value: not a valid ${payload.field}`);
        await this.events.update(scope, access.event, eventFieldPatch(payload.field, value), tx);
      },
    );
  }

  /**
   * Answers a question card. An answer that fits the event field the question is about fills it
   * in; any other answer becomes a memory. Either way the agent runs again with the new knowledge.
   */
  answer(
    org: OrgContext,
    access: EventAccess,
    suggestionId: string,
    input: AnswerQuestionInput,
  ): Promise<void> {
    const eventId = access.event.id;
    return this.accept(
      org,
      access,
      'question',
      [{ suggestionId }],
      async (tx, _item, { row, scope }) => {
        const { eventField } = questionPayloadSchema.parse(row.payload);
        const value = eventField && normalizeEventFieldValue(eventField, input.text);
        const fieldEmpty =
          eventField !== null &&
          (access.event[eventField] === null || access.event[eventField] === '');
        if (eventField && value && fieldEmpty) {
          await this.events.update(scope, access.event, eventFieldPatch(eventField, value), tx);
        } else {
          await this.suggestions.insertMemories(tx, [
            {
              organizationId: org.organizationId,
              eventId,
              content: `${row.title} ${input.text}`,
              source: 'organizer_answer',
              confidence: 'high',
              citations: [],
              runId: row.runId,
              suggestionId: row.id,
            },
          ]);
        }
        await this.runs.enqueue(
          {
            organizationId: org.organizationId,
            eventId,
            feature: 'task_suggestions',
            trigger: 'question_answered',
            requestedByUserId: org.userId,
          },
          tx,
        );
      },
      { answer: { text: input.text } },
    );
  }

  /** Rejects a suggestion, or dismisses a question: it won't be made again for this event. */
  async reject(org: OrgContext, access: EventAccess, suggestionId: string): Promise<void> {
    assertWritable(access.event);
    const current = await this.suggestions.find(access.event.id, suggestionId);
    // What a document says is only decided on in its review.
    if (!current || current.kind === 'document_proposal') {
      throw new NotFoundException('Suggestion not found');
    }
    await this.db.transaction(async (tx) => {
      await this.decide(tx, org, access, suggestionId, current.kind, 'rejected');
      await this.publish(tx, access);
    });
  }

  async markSeen(access: EventAccess, suggestionIds: string[]): Promise<void> {
    await this.suggestions.markSeen(access.event.id, suggestionIds);
  }

  /** Marks the pending suggestion decided and logs it; 404 or 409 when it can't be. */
  async decide(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    suggestionId: string,
    kind: AiSuggestionKind,
    status: 'accepted' | 'rejected',
    extra: DecisionExtra = {},
  ): Promise<AiSuggestionRow> {
    const eventId = access.event.id;
    const current = await this.suggestions.find(eventId, suggestionId, tx);
    if (!current || current.kind !== kind) throw new NotFoundException('Suggestion not found');
    const row = await this.suggestions.decide(
      tx,
      eventId,
      suggestionId,
      kind,
      status,
      org.userId,
      extra,
    );
    if (!row) throw new ConflictException('The suggestion was already handled');
    await recordActivity(tx, org, {
      action: status,
      entityType: 'ai_suggestion',
      entity: row,
      before: current,
      eventId,
      values: SUGGESTION_LOGGED_VALUES,
    });
    return row;
  }

  /** Tells the open pages that the event's suggestions changed. */
  publish(tx: Transaction, access: EventAccess): Promise<void> {
    return this.live.publish(tx, { type: 'ai_suggestions', eventId: access.event.id });
  }
}

/** Validates the stored payload against its kind's schema on the way out. */
export function toSuggestionDto(row: AiSuggestionRow): AiSuggestionDto {
  return aiSuggestionSchema.parse({
    id: row.id,
    eventId: row.eventId,
    kind: row.kind,
    status: row.status,
    title: row.title,
    explanation: row.explanation,
    payload: row.payload,
    citations: row.citations,
    answer: row.answer ?? null,
    createdAt: row.createdAt.toISOString(),
    seenAt: row.seenAt?.toISOString() ?? null,
  });
}
