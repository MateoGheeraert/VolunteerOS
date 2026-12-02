import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { recordActivity, withSource } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database, Transaction } from '../../db/database.js';
import { budgetEntry, member, supplier, task, team } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import { BudgetService } from '../../features/budget/budget.service.js';
import { assertWritable } from '../../features/events/event-status.js';
import type { UpdateEventInput } from '../../features/events/events.schemas.js';
import { EventsService } from '../../features/events/events.service.js';
import { PlanningService } from '../../features/planning/planning.service.js';
import { shiftWindow } from '../../features/planning/planning-rules.js';
import { AUDIENCE_LOGGED_VALUES } from '../../features/promotion/promotion-rules.js';
import { PromotionRepository } from '../../features/promotion/promotion.repository.js';
import { SuppliersService } from '../../features/suppliers/suppliers.service.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import { LiveUpdatesService } from '../../jobs/live-updates.service.js';
import { FileStorage } from '../../storage/file-storage.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { documentReviewResultSchema, type DocumentProposalPayload } from '../ai.types.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { AiRunsService, toRunDto } from '../runs/ai-runs.service.js';
import { findEvent } from '../runs/run-context.js';
import { normalizeText } from '../shared/text.js';
import { SOURCE_DOCUMENT_TYPES } from '../source-documents/source-documents.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import type {
  DocumentReviewDto,
  FinishDocumentReviewInput,
  FinishedDocumentReviewDto,
  StartDocumentReviewInput,
} from './document-review.api-schemas.js';
import { datesChanged, inAddingOrder, type AcceptedProposal } from './document-review-finish.js';
import { DocumentReviewRepository } from './document-review.repository.js';
import { cutShift } from './plan-teams.js';

/** Why finishing can't go on; the 409's message starts with it. */
const refuse = (reason: string, explanation: string) =>
  new ConflictException(`${reason}: ${explanation}`);

/**
 * Setting up an event from documents (docs/info.md §7.12): giving Mila the event's documents, the
 * review of what she read, and finishing it. Routes have already authorized the event for
 * 'manage'.
 */
@Injectable()
export class DocumentReviewService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reviews: DocumentReviewRepository,
    private readonly availability: AiAvailability,
    private readonly runs: AiRunsService,
    private readonly storage: FileStorage,
    private readonly suggestions: AiSuggestionsRepository,
    private readonly decisions: AiSuggestionsService,
    private readonly events: EventsService,
    private readonly tasks: TasksService,
    private readonly planning: PlanningService,
    private readonly budget: BudgetService,
    private readonly suppliers: SuppliersService,
    private readonly promotion: PromotionRepository,
    private readonly live: LiveUpdatesService,
  ) {}

  get available(): boolean {
    return this.availability.enabled && this.storage.enabled;
  }

  /** Gives Mila the event's documents to read. Once per event: a second time is a 409. */
  async start(
    org: OrgContext,
    access: EventAccess,
    input: StartDocumentReviewInput,
  ): Promise<void> {
    const eventId = access.event.id;
    assertWritable(access.event);
    if (!this.available) throw refuse('unavailable', 'AI or file storage is off');

    const ids = input.sources.map(({ uploadId }) => uploadId);
    const files = await this.reviews.findEventFiles(org.organizationId, eventId, ids);
    if (files.length !== ids.length) {
      throw new BadRequestException('sources: not all are files of this event');
    }
    if (files.some((file) => !SOURCE_DOCUMENT_TYPES.includes(file.mimeType))) {
      throw new BadRequestException('sources: Mila reads .docx, .xlsx, .csv and .txt');
    }

    await this.db.transaction(async (tx) => {
      const review = await this.reviews.insert(
        tx,
        {
          organizationId: org.organizationId,
          eventId,
          context: input.context || null,
          createdByUserId: org.userId,
        },
        input.sources,
      );
      if (!review) throw refuse('exists', 'this event has a document review already');
      await recordActivity(tx, org, {
        action: 'created',
        entityType: 'document_review',
        entity: review,
        before: null,
        eventId,
      });
      await this.runs.enqueue(
        {
          organizationId: org.organizationId,
          eventId,
          feature: 'document_review',
          trigger: 'on_demand',
          requestedByUserId: org.userId,
        },
        tx,
      );
    });
  }

  /** The review as its page shows it; 404 when the event has none. */
  async get(access: EventAccess): Promise<DocumentReviewDto> {
    const { event } = access;
    const review = await this.reviews.find(event.id);
    if (!review) throw new NotFoundException('This event has no document review');
    const [sources, run, proposals] = await Promise.all([
      this.reviews.listSources(review.id),
      this.runs.latest(event.id, 'document_review'),
      this.suggestions.listOfKind(event.id, 'document_proposal'),
    ]);
    const result = review.result && documentReviewResultSchema.parse(review.result);
    return {
      context: review.context,
      finishedAt: review.finishedAt?.toISOString() ?? null,
      run: run ? toRunDto(run) : null,
      datesChanged: datesChanged(result, event),
      documents: sources.map(({ upload, subject }) => {
        const read = result?.documents.find(({ uploadId }) => uploadId === upload.id);
        return {
          uploadId: upload.id,
          name: upload.name,
          subject,
          state: read?.state ?? 'waiting',
          readUpTo: read?.state === 'cut' ? read.readUpTo : null,
          reason: read?.state === 'unreadable' ? read.reason : null,
        };
      }),
      proposals: proposals
        .filter((row) => row.status === 'pending')
        .map((row) => ({
          id: row.id,
          title: row.title,
          payload: row.payload as DocumentProposalPayload,
          citations: row.citations,
        })),
      notTaken: result?.notTaken ?? [],
      leftOut: result?.leftOut ?? 0,
    };
  }

  /** Mila reads the documents again: after a failure, or when the event's dates changed. */
  async readAgain(org: OrgContext, access: EventAccess): Promise<AiRunDto> {
    const review = await this.reviews.find(access.event.id);
    if (!review) throw new NotFoundException('This event has no document review');
    if (review.finishedAt) throw refuse('finished', 'the review was finished');
    return this.runs.request(org, access, 'document_review');
  }

  /**
   * Adds the proposals the organizer kept, through the normal services as the organizer, and
   * rejects the others for good; all in one transaction. A proposal whose item exists by now is
   * skipped. 409 when the review was finished, read again or its dates changed meanwhile.
   */
  async finish(
    org: OrgContext,
    access: EventAccess,
    input: FinishDocumentReviewInput,
  ): Promise<FinishedDocumentReviewDto> {
    assertWritable(access.event);
    const eventId = access.event.id;
    const counts = await this.db.transaction(async (tx) => {
      const review = await this.reviews.lock(tx, eventId);
      if (!review) throw new NotFoundException('This event has no document review');
      if (review.finishedAt) throw refuse('finished', 'the review was finished');
      const run = await this.runs.latest(eventId, 'document_review');
      if (run?.id !== input.runId || run.status !== 'succeeded') {
        throw refuse('changed', 'Mila read the documents again meanwhile');
      }
      const event = (await findEvent(tx, org.organizationId, eventId))!;
      const result = review.result && documentReviewResultSchema.parse(review.result);
      if (datesChanged(result, event)) throw refuse('dates_changed', 'the event moved');

      const pending = (await this.suggestions.listOfKind(eventId, 'document_proposal', tx)).filter(
        (row) => row.status === 'pending',
      );
      const accepted = new Set(input.accepted);
      if ([...accepted].some((id) => !pending.some((row) => row.id === id))) {
        throw refuse('changed', 'a proposal is no longer open');
      }

      let added = 0;
      let skipped = 0;
      for (const proposal of inAddingOrder(pending.filter(({ id }) => accepted.has(id)))) {
        if (await this.add(tx, org, access, proposal)) added++;
        else {
          await this.suggestions.dismissStale(tx, eventId, [proposal.row.dedupKey]);
          skipped++;
        }
      }
      for (const row of pending.filter(({ id }) => !accepted.has(id))) {
        await this.decisions.decide(tx, org, access, row.id, row.kind, 'rejected');
      }

      const finished = await this.reviews.finish(tx, review.id, org.userId);
      await recordActivity(tx, org, {
        action: 'finished',
        entityType: 'document_review',
        entity: finished,
        eventId,
      });
      // Now Mila looks for what the documents didn't have, as she does for a new event.
      await this.runs.enqueue(
        {
          organizationId: org.organizationId,
          eventId,
          feature: 'task_suggestions',
          trigger: 'event_created',
          requestedByUserId: org.userId,
        },
        tx,
      );
      await this.live.publish(tx, { type: 'ai_suggestions', eventId });
      return { added, skipped };
    });
    return counts;
  }

  /**
   * Marks the proposal accepted and makes its change with it as the source; false when its item
   * exists by now (or no longer fits), so there is nothing to add.
   */
  private async add(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    { row, payload }: AcceptedProposal,
  ): Promise<boolean> {
    const eventId = access.event.id;
    // Each change sees the event as the ones before left it.
    const event = (await findEvent(tx, org.organizationId, eventId))!;
    const scope = withSource(org, { type: 'ai_suggestion', id: row.id });
    const accept = () => this.decisions.decide(tx, org, access, row.id, row.kind, 'accepted');
    const now = { ...access, event };

    switch (payload.type) {
      case 'event_field': {
        const patch = eventPatch(payload);
        if (event[payload.field] !== null && event[payload.field] !== '') return false;
        await accept();
        await this.events.update(scope, event, patch, tx);
        return true;
      }
      case 'audience': {
        const current = await this.promotion.findAudience(eventId, tx);
        const patch = audiencePatch(payload);
        const filledIn = Object.keys(patch).some((key) => {
          const value = current?.[key as keyof typeof patch];
          return Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined;
        });
        if (filledIn) return false;
        await accept();
        const saved = await this.promotion.upsertAudience(tx, eventId, {
          audiences: current?.audiences ?? [],
          description: current?.description ?? null,
          ageMin: current?.ageMin ?? null,
          ageMax: current?.ageMax ?? null,
          region: current?.region ?? null,
          entryPriceCents: current?.entryPriceCents ?? null,
          pitch: current?.pitch ?? null,
          promotionBudgetCents: current?.promotionBudgetCents ?? null,
          ...patch,
        });
        await recordActivity(tx, scope, {
          action: current ? 'updated' : 'created',
          entityType: 'event_audience',
          entity: saved,
          before: current ?? null,
          eventId,
          values: AUDIENCE_LOGGED_VALUES,
        });
        return true;
      }
      case 'supplier': {
        if (await this.supplierNamed(tx, org.organizationId, payload.name)) return false;
        await accept();
        await this.suppliers.createInTransaction(tx, scope, {
          name: payload.name,
          category: payload.category,
          contactName: payload.contactName,
          email: payload.email,
          phone: payload.phone,
          website: payload.website,
          notes: null,
        });
        return true;
      }
      case 'task': {
        const titles = await tx
          .select({ title: task.title })
          .from(task)
          .where(and(eq(task.eventId, eventId), notDeleted(task)));
        if (titles.some(({ title }) => normalizeText(title) === normalizeText(payload.title))) {
          return false;
        }
        await accept();
        const labelIds = payload.promotion
          ? [(await this.promotion.ensurePromotionLabel(scope, eventId, tx)).id]
          : [];
        // Someone who left the organization since is no longer assigned.
        const memberId =
          payload.assignee?.userId &&
          (await this.isMember(tx, org.organizationId, payload.assignee.userId))
            ? payload.assignee.userId
            : null;
        await this.tasks.createInTransaction(tx, scope, now, {
          title: payload.title,
          description: payload.description,
          status: payload.status,
          priority: payload.priority,
          dueDate: payload.dueDate,
          assigneeUserId: memberId,
          assigneeName: memberId
            ? null
            : ((payload.assignee?.userId ? null : payload.assignee?.name) ?? null),
          labelIds,
        });
        return true;
      }
      case 'team': {
        const names = await tx
          .select({ name: team.name })
          .from(team)
          .where(and(eq(team.eventId, eventId), notDeleted(team)));
        if (names.some(({ name }) => normalizeText(name) === normalizeText(payload.name))) {
          return false;
        }
        // Without the build-up or teardown, shifts are cut to the hours the event has.
        const hours = shiftWindow(event);
        const shifts = payload.shifts.flatMap((shift) => {
          const cut = cutShift(shift, hours);
          return cut ? [{ ...cut, capacity: shift.capacity }] : [];
        });
        if (shifts.length === 0) return false;
        await accept();
        const created = await this.planning.createTeamInTransaction(tx, scope, event, {
          name: payload.name,
          description: payload.description,
          defaultMeetingPoint: payload.meetingPoint,
        });
        for (const shift of shifts) {
          await this.planning.createShiftInTransaction(tx, scope, event, {
            teamId: created.id,
            meetingPoint: payload.meetingPoint,
            ...shift,
          });
        }
        return true;
      }
      case 'budget_line': {
        const lines = await tx
          .select({ type: budgetEntry.type, title: budgetEntry.title })
          .from(budgetEntry)
          .where(and(eq(budgetEntry.eventId, eventId), notDeleted(budgetEntry)));
        const exists = lines.some(
          ({ type, title }) =>
            type === payload.entryType && normalizeText(title) === normalizeText(payload.title),
        );
        if (exists) return false;
        await accept();
        // The supplier as it is now: added in this review, or switched off and so not there.
        const linked =
          payload.supplier &&
          (await this.supplierNamed(tx, org.organizationId, payload.supplier.name));
        await this.budget.createInTransaction(tx, scope, now, {
          type: payload.entryType,
          title: payload.title,
          estimatedCents: payload.estimatedCents,
          actualCents: null,
          notes: payload.notes,
          supplierId: linked && !linked.archivedAt ? linked.id : null,
        });
        return true;
      }
    }
  }

  private async supplierNamed(tx: Transaction, organizationId: string, name: string) {
    const rows = await tx
      .select({ id: supplier.id, name: supplier.name, archivedAt: supplier.archivedAt })
      .from(supplier)
      .where(and(eq(supplier.organizationId, organizationId), notDeleted(supplier)));
    return rows.find((row) => normalizeText(row.name) === normalizeText(name));
  }

  private async isMember(tx: Transaction, organizationId: string, userId: string) {
    const [row] = await tx
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
      .limit(1);
    return row !== undefined;
  }
}

type EventField = Extract<DocumentProposalPayload, { type: 'event_field' }>;
type AudienceField = Extract<DocumentProposalPayload, { type: 'audience' }>;

function eventPatch({ field, value }: EventField): UpdateEventInput {
  switch (field) {
    case 'setupStartsAt':
    case 'teardownEndsAt':
      return { [field]: new Date(value) };
    case 'expectedAttendance':
      return { expectedAttendance: Number(value) };
    default:
      return { [field]: value };
  }
}

function audiencePatch(payload: AudienceField) {
  switch (payload.field) {
    case 'ages':
      return { ageMin: payload.value.min, ageMax: payload.value.max };
    case 'audiences':
      return { audiences: payload.value };
    case 'description':
      return { description: payload.value };
    case 'region':
      return { region: payload.value };
    case 'pitch':
      return { pitch: payload.value };
    case 'entryPriceCents':
      return { entryPriceCents: payload.value };
    case 'promotionBudgetCents':
      return { promotionBudgetCents: payload.value };
  }
}
