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
import type { AiSuggestionRow } from '../../db/schema/index.js';
import { rethrowUnique } from '../../db/unique-violation.js';
import { BudgetService } from '../../features/budget/budget.service.js';
import { assertWritable } from '../../features/events/event-status.js';
import type { UpdateEventInput } from '../../features/events/events.schemas.js';
import { EventsService } from '../../features/events/events.service.js';
import { shiftWindow } from '../../features/planning/planning-rules.js';
import { PlanningService } from '../../features/planning/planning.service.js';
import { PromotionRepository } from '../../features/promotion/promotion.repository.js';
import { PromotionService } from '../../features/promotion/promotion.service.js';
import { SuppliersService } from '../../features/suppliers/suppliers.service.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import { LiveUpdatesService } from '../../jobs/live-updates.service.js';
import { FileStorage } from '../../storage/file-storage.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { documentReviewResultSchema, type DocumentProposalPayload } from '../ai.types.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { AiRunsService, toRunDto } from '../runs/ai-runs.service.js';
import { findEvent } from '../runs/run-context.js';
import { SOURCE_DOCUMENT_TYPES } from '../source-documents/source-documents.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import {
  assigneeOf,
  audiencePatch,
  datesChanged,
  existsAlready,
  inAddingOrder,
  supplierNamed,
  type AcceptedProposal,
  type AudienceFields,
  type Existing,
} from './document-review-finish.js';
import type {
  DocumentReviewDto,
  FinishDocumentReviewInput,
  FinishedDocumentReviewDto,
  StartDocumentReviewInput,
} from './document-review.api-schemas.js';
import { DocumentReviewRepository } from './document-review.repository.js';
import { cutShift } from './plan-teams.js';

/** Why it can't go on; the 409's message starts with it. */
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
    private readonly promotionService: PromotionService,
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
    const review = await this.findReview(event.id);
    const [sources, run, proposals] = await Promise.all([
      this.reviews.listSources(review.id),
      this.runs.latest(event.id, 'document_review'),
      this.suggestions.listOfKind(event.id, 'document_proposal'),
    ]);
    const result = review.result && documentReviewResultSchema.parse(review.result);
    const hours = shiftWindow(event);
    return {
      context: review.context,
      finishedAt: review.finishedAt?.toISOString() ?? null,
      run: run ? toRunDto(run) : null,
      datesChanged: datesChanged(result, event),
      hours: { startsAt: hours.startsAt.toISOString(), endsAt: hours.endsAt.toISOString() },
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
    const review = await this.findReview(access.event.id);
    if (review.finishedAt) throw refuse('finished', 'the review was finished');
    return this.runs.request(org, access, 'document_review');
  }

  /**
   * Adds the proposals the organizer kept, through the normal services as the organizer, and
   * rejects the others for good; all in one transaction. A proposal whose item exists by now (or
   * no longer fits the event) is skipped. 409 when the review was finished, read again or its
   * dates changed meanwhile.
   */
  async finish(
    org: OrgContext,
    access: EventAccess,
    input: FinishDocumentReviewInput,
  ): Promise<FinishedDocumentReviewDto> {
    assertWritable(access.event);
    const eventId = access.event.id;
    return this.db
      .transaction(async (tx) => {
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

        const pending = (
          await this.suggestions.listOfKind(eventId, 'document_proposal', tx)
        ).filter((row) => row.status === 'pending');
        const accepted = new Set(input.accepted);
        if ([...accepted].some((id) => !pending.some((row) => row.id === id))) {
          throw refuse('changed', 'a proposal is no longer open');
        }

        const existing = await this.reviews.existing(tx, org.organizationId, eventId);
        let added = 0;
        let skipped = 0;
        for (const proposal of inAddingOrder(pending.filter(({ id }) => accepted.has(id)))) {
          if (await this.add(tx, org, access, existing, proposal)) added++;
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
      })
      .catch((error: unknown) =>
        // An organizer made a supplier of the same name meanwhile.
        rethrowUnique(
          error,
          'supplier_organization_name_uidx',
          'changed: a supplier was added meanwhile',
        ),
      );
  }

  /**
   * Marks the proposal accepted and makes its change with it as the source; false when its item
   * exists by now (or no longer fits), so there is nothing to add. `existing` is kept up to date.
   */
  private async add(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    existing: Existing,
    { row, payload }: AcceptedProposal,
  ): Promise<boolean> {
    const eventId = access.event.id;
    // Each change sees the event as the ones before left it.
    const event = (await findEvent(tx, org.organizationId, eventId))!;
    const audience = (await this.promotion.findAudience(eventId, tx)) ?? null;
    if (existsAlready(payload, existing, event, audience)) return false;
    const scope = withSource(org, { type: 'ai_suggestion', id: row.id });
    const now = { ...access, event };

    switch (payload.type) {
      case 'event_field':
        await this.accept(tx, org, access, row);
        await this.events.update(scope, event, eventPatch(payload), tx);
        return true;
      case 'audience':
        await this.accept(tx, org, access, row);
        await this.promotionService.updateAudienceInTransaction(tx, scope, now, {
          ...(audience ?? EMPTY_AUDIENCE),
          ...audiencePatch(payload),
        });
        return true;
      case 'supplier': {
        await this.accept(tx, org, access, row);
        const created = await this.suppliers.createInTransaction(tx, scope, {
          name: payload.name,
          category: payload.category,
          contactName: payload.contactName,
          email: payload.email,
          phone: payload.phone,
          website: payload.website,
          notes: null,
        });
        existing.suppliers.push({ id: created.id, name: created.name, archived: false });
        return true;
      }
      case 'task': {
        await this.accept(tx, org, access, row);
        const labelIds = payload.promotion
          ? [(await this.promotion.ensurePromotionLabel(scope, eventId, tx)).id]
          : [];
        const memberId = payload.assignee?.userId;
        const stillMember =
          memberId != null && (await this.reviews.isMember(tx, org.organizationId, memberId));
        await this.tasks.createInTransaction(tx, scope, now, {
          title: payload.title,
          description: payload.description,
          status: payload.status,
          priority: payload.priority,
          dueDate: payload.dueDate,
          ...assigneeOf(payload.assignee, stillMember),
          labelIds,
        });
        existing.taskTitles.push(payload.title);
        return true;
      }
      case 'team': {
        // Without the build-up or teardown, shifts are cut to the hours the event has.
        const hours = shiftWindow(event);
        const shifts = payload.shifts.flatMap((shift) => {
          const cut = cutShift(shift, hours);
          return cut ? [{ ...cut, capacity: shift.capacity }] : [];
        });
        if (shifts.length === 0) return false;
        await this.accept(tx, org, access, row);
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
        existing.teamNames.push(payload.name);
        return true;
      }
      case 'budget_line': {
        await this.accept(tx, org, access, row);
        // The supplier as it is now: added in this review, or switched off and so not there.
        const linked = payload.supplier && supplierNamed(existing, payload.supplier.name);
        await this.budget.createInTransaction(tx, scope, now, {
          type: payload.entryType,
          title: payload.title,
          estimatedCents: payload.estimatedCents,
          actualCents: null,
          notes: payload.notes,
          supplierId: linked && !linked.archived ? linked.id : null,
        });
        existing.budgetLines.push({ type: payload.entryType, title: payload.title });
        return true;
      }
    }
  }

  private accept(tx: Transaction, org: OrgContext, access: EventAccess, row: AiSuggestionRow) {
    return this.decisions.decide(tx, org, access, row.id, row.kind, 'accepted');
  }

  /** The event's review, or a 404. */
  private async findReview(eventId: string) {
    const review = await this.reviews.find(eventId);
    if (!review) throw new NotFoundException('This event has no document review');
    return review;
  }
}

const EMPTY_AUDIENCE: AudienceFields = {
  audiences: [],
  description: null,
  ageMin: null,
  ageMax: null,
  region: null,
  entryPriceCents: null,
  pitch: null,
  promotionBudgetCents: null,
};

type EventField = Extract<DocumentProposalPayload, { type: 'event_field' }>;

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
