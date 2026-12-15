import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { z } from 'zod';
import { withSource } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database, Transaction } from '../../db/database.js';
import { aiRun, type AiRunRow } from '../../db/schema/index.js';
import { updateBudgetEntrySchema } from '../../features/budget/budget.schemas.js';
import { BudgetService } from '../../features/budget/budget.service.js';
import { assertWritable } from '../../features/events/event-status.js';
import { updateEventSchema } from '../../features/events/events.schemas.js';
import { EventsService } from '../../features/events/events.service.js';
import { createLabelSchema, updateLabelSchema } from '../../features/labels/labels.schemas.js';
import { LabelsService } from '../../features/labels/labels.service.js';
import { updateShiftSchema, updateTeamSchema } from '../../features/planning/planning.schemas.js';
import { PlanningService } from '../../features/planning/planning.service.js';
import {
  createSupplierSchema,
  updateSupplierSchema,
} from '../../features/suppliers/suppliers.schemas.js';
import { SuppliersService } from '../../features/suppliers/suppliers.service.js';
import { updateTaskSchema } from '../../features/tasks/tasks.schemas.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import { renameUploadSchema } from '../../features/uploads/uploads.schemas.js';
import { UploadsService } from '../../features/uploads/uploads.service.js';
import type { Citation } from '../ai.types.js';
import { itemChangePayloadSchema, type ItemChangePayload } from '../ai.types.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import { ITEM_SPECS, type ChangeItemType, type ChangeOp } from './change-fields.js';
import {
  changeTitle,
  createFields,
  diffFields,
  MAX_CHANGES_PER_ANSWER,
  outdatedFields,
  toPatch,
  type FieldChange,
  type ResolveContext,
  type Result,
} from './change-rules.js';
import { MilaChangesRepository, type ChangeScope } from './mila-changes.repository.js';

/** One change Mila asks for, its item already resolved from her ref. */
export interface ChangeRequest {
  op: ChangeOp;
  itemType: ChangeItemType;
  /** The item to change or remove; null for a new one. */
  itemId: string | null;
  fields: Record<string, unknown>;
  /** Why, in her words: the proposal's explanation. */
  reason: string;
}

/** How accepting went: made, or closed because the item moved on (docs/info.md §7.13). */
export type AcceptOutcome = 'applied' | 'outdated';

/** Kinds of item a citation can name. */
const CITABLE = new Set<ChangeItemType>(['event', 'task', 'team', 'shift', 'budget_entry']);

/**
 * Mila's changes to single items from the chat (docs/info.md §7.13 "Changing items", card 152).
 * She proposes; nothing changes until the organizer accepts. Proposing reads the item now and
 * keeps its old values; accepting checks them again, in the transaction that marks the proposal,
 * and either applies the change through the item's own service as the organizer or closes the
 * proposal as outdated without writing anything.
 *
 * The proposals of one answer are kept under one run of the feature `mila_chat`, stored as
 * succeeded at once (no job, no model call), so they show as that answer's proposal block.
 */
@Injectable()
export class MilaChangesService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly changes: MilaChangesRepository,
    private readonly suggestions: AiSuggestionsRepository,
    private readonly decisions: AiSuggestionsService,
    private readonly events: EventsService,
    private readonly tasks: TasksService,
    private readonly budget: BudgetService,
    private readonly planning: PlanningService,
    private readonly suppliers: SuppliersService,
    private readonly labels: LabelsService,
    private readonly uploads: UploadsService,
  ) {}

  /** What her words can point to in this event: its labels and the organization's members. */
  async resolveContext(org: OrgContext, access: EventAccess): Promise<Omit<ResolveContext, 'ref'>> {
    const [labels, members] = await Promise.all([
      this.changes.listLabels(access.event.id),
      this.changes.listMembers(org.organizationId),
    ]);
    return { labels, members };
  }

  /**
   * Proposes one change, under the answer's run (`holder`, made on first use). Returns what
   * became of it as text for Mila: the proposal's heading, or why she couldn't propose it.
   */
  async propose(
    org: OrgContext,
    access: EventAccess,
    holder: () => Promise<AiRunRow>,
    request: ChangeRequest,
    ctx: ResolveContext,
  ): Promise<Result<string>> {
    assertWritable(access.event);
    const scope: ChangeScope = { organizationId: org.organizationId, eventId: access.event.id };
    const spec = ITEM_SPECS[request.itemType];
    if (!spec.ops.includes(request.op)) {
      return { ok: false, error: `een ${spec.noun} kun je niet ${opWords[request.op]}` };
    }
    const names = await this.changes.names(scope);

    let itemName: string;
    let fieldChanges: FieldChange[] = [];
    const notes: string[] = [];
    if (request.op === 'create') {
      const created = createFields(request.itemType, request.fields, ctx, names);
      if (!created.ok) return created;
      fieldChanges = created.value;
      itemName = String(created.value.find((c) => c.field === 'name')?.to ?? spec.noun);
    } else {
      const current = request.itemId
        ? await this.changes.snapshot(scope, request.itemType, request.itemId)
        : undefined;
      if (!current) return { ok: false, error: `die ${spec.noun} bestaat niet (meer)` };
      itemName = current.name;
      if (request.op === 'update') {
        const diff = diffFields(request.itemType, current.values, request.fields, ctx, names);
        if (!diff.ok) return diff;
        fieldChanges = diff.value;
        if (request.itemType === 'shift' && request.itemId) {
          notes.push(...(await this.shiftNotes(access, request.itemId)));
        }
      } else {
        notes.push(...(await this.changes.removalNotes(scope, request.itemType, request.itemId!)));
      }
    }
    if (request.itemType === 'supplier') notes.push('Geldt voor alle events');

    const run = await holder();
    const made = await this.suggestions.countForRun(run.id);
    if (made >= MAX_CHANGES_PER_ANSWER) {
      return {
        ok: false,
        error: `meer dan ${MAX_CHANGES_PER_ANSWER} wijzigingen in één keer: vraag om het kleiner te maken`,
      };
    }
    const payload: ItemChangePayload = {
      op: request.op,
      itemType: request.itemType,
      itemId: request.itemId,
      itemName,
      changes: fieldChanges,
      notes,
    };
    const title = changeTitle(request.op, request.itemType, itemName, fieldChanges);
    const citations: Citation[] =
      request.itemId && CITABLE.has(request.itemType)
        ? [{ type: request.itemType as Citation['type'], id: request.itemId, label: itemName }]
        : [];
    await this.db.transaction(async (tx) => {
      await this.suggestions.upsert(tx, [
        {
          organizationId: org.organizationId,
          eventId: access.event.id,
          runId: run.id,
          kind: 'item_change',
          dedupKey: changeKey(run.id, payload),
          title,
          explanation: request.reason.trim() || title,
          payload,
          citations,
        },
      ]);
      await this.decisions.publish(tx, access);
    });
    return { ok: true, value: title };
  }

  /** The run that keeps an answer's changes, stored as done: it does no work of its own. */
  async createHolder(org: OrgContext, access: EventAccess): Promise<AiRunRow> {
    const now = new Date();
    const [run] = await this.db
      .insert(aiRun)
      .values({
        organizationId: org.organizationId,
        eventId: access.event.id,
        feature: 'mila_chat',
        trigger: 'on_demand',
        status: 'succeeded',
        requestedByUserId: org.userId,
        startedAt: now,
        finishedAt: now,
      })
      .returning();
    return run as AiRunRow;
  }

  /**
   * Accepts a change: applies it through the item's own service as the organizer, or closes it as
   * outdated when a field it changes, or the item itself, moved on since. 404 for an unknown
   * proposal, 409 for one already decided or on an archived event; a value the item's own
   * validation refuses is a 400 and leaves the proposal open.
   */
  async accept(org: OrgContext, access: EventAccess, suggestionId: string): Promise<AcceptOutcome> {
    assertWritable(access.event);
    const eventId = access.event.id;
    const scope: ChangeScope = { organizationId: org.organizationId, eventId };
    return this.db.transaction(async (tx) => {
      const row = await this.suggestions.lock(tx, eventId, suggestionId, 'item_change');
      if (!row) throw new NotFoundException('Suggestion not found');
      const payload = itemChangePayloadSchema.parse(row.payload);

      if (payload.op !== 'create' && payload.itemId) {
        // Locked until the change is made: an edit by hand or a second accept waits, then sees it.
        const current = await this.changes.snapshot(scope, payload.itemType, payload.itemId, tx, {
          lock: true,
        });
        // An item that is gone is outdated with no fields: the card says it no longer exists.
        const outdated = current ? outdatedFields(payload.changes, current.values) : [];
        if ((!current || outdated.length > 0) && row.status === 'pending') {
          await this.suggestions.setPayload(tx, row, { ...payload, outdated });
          await this.suggestions.dismissStale(tx, eventId, [row.dedupKey]);
          await this.decisions.publish(tx, access);
          return 'outdated';
        }
      }

      const accepted = await this.decisions.decide(
        tx,
        org,
        access,
        suggestionId,
        'item_change',
        'accepted',
      );
      const asOrganizer = withSource(org, { type: 'ai_suggestion', id: accepted.id });
      await this.apply(tx, asOrganizer, access, payload);
      if (payload.op === 'delete' && payload.itemId) {
        const others = await this.changes.pendingChangesTo(tx, eventId, payload.itemId);
        await this.suggestions.dismissStale(tx, eventId, others);
      }
      await this.decisions.publish(tx, access);
      return 'applied';
    });
  }

  /** Makes the change through the item's own service, with its validation and permissions. */
  private async apply(
    tx: Transaction,
    scope: OrgContext,
    access: EventAccess,
    payload: ItemChangePayload,
  ): Promise<void> {
    const { op, itemType, itemId } = payload;
    const patch = toPatch(payload.changes);
    const id = itemId ?? '';
    const event = access.event;
    switch (`${itemType}:${op}`) {
      case 'event:update':
        await this.events.update(scope, event, valid(updateEventSchema, patch), tx);
        return;
      case 'task:update':
        await this.tasks.updateInTransaction(tx, scope, access, id, valid(updateTaskSchema, patch));
        return;
      case 'task:delete':
        await this.tasks.removeInTransaction(tx, scope, access, id);
        return;
      case 'budget_entry:update':
        await this.budget.updateInTransaction(
          tx,
          scope,
          access,
          id,
          valid(updateBudgetEntrySchema, patch),
        );
        return;
      case 'budget_entry:delete':
        await this.budget.removeInTransaction(tx, scope, access, id);
        return;
      case 'team:update':
        await this.planning.updateTeamInTransaction(
          tx,
          scope,
          event,
          id,
          valid(updateTeamSchema, patch),
        );
        return;
      case 'team:delete':
        // The proposal named the volunteers on its shifts: accepting it is the confirmation.
        await this.planning.removeTeamInTransaction(tx, scope, event, id, true);
        return;
      case 'shift:update':
        await this.planning.updateShiftInTransaction(
          tx,
          scope,
          event,
          id,
          valid(updateShiftSchema, patch),
        );
        return;
      case 'shift:delete':
        await this.planning.removeShiftInTransaction(tx, scope, event, id, true);
        return;
      case 'supplier:create':
        await this.suppliers.createInTransaction(tx, scope, valid(createSupplierSchema, patch));
        return;
      case 'supplier:update':
        await this.suppliers.updateInTransaction(tx, scope, id, valid(updateSupplierSchema, patch));
        return;
      case 'label:create':
        await this.labels.createInTransaction(tx, scope, access, valid(createLabelSchema, patch));
        return;
      case 'label:update':
        await this.labels.updateInTransaction(
          tx,
          scope,
          access,
          id,
          valid(updateLabelSchema, patch),
        );
        return;
      case 'label:delete':
        await this.labels.removeInTransaction(tx, scope, access, id);
        return;
      case 'upload:update':
        await this.uploads.renameInTransaction(
          tx,
          scope,
          access,
          id,
          valid(renameUploadSchema, patch),
        );
        return;
      case 'upload:delete':
        await this.uploads.removeInTransaction(tx, scope, access, id);
        return;
      default:
        throw new BadRequestException(`A ${itemType} can't be ${op}d`);
    }
  }

  /**
   * Who a shift change reaches: the volunteers on it. After the schedule was sent they hear of it
   * only when the organizer tells them, as after a change by hand.
   */
  private async shiftNotes(access: EventAccess, shiftId: string): Promise<string[]> {
    const n = await this.changes.volunteersOn(access.event.id, [shiftId]);
    if (n === 0) return [];
    const who = n === 1 ? '1 vrijwilliger staat' : `${n} vrijwilligers staan`;
    return access.event.schedulePublishedAt
      ? [`${who} op deze shift; ze moeten daarna nog een melding krijgen`]
      : [`${who} op deze shift`];
  }
}

const opWords: Record<ChangeOp, string> = {
  update: 'aanpassen',
  delete: 'verwijderen',
  create: 'toevoegen',
};

/**
 * The proposal's key: the answer's run and what it changes. Asked again in a later answer it is a
 * new proposal, since a change rejected once may be wanted later; asked twice in one answer (a
 * repeat, or the fallback model running the turn again) it is the same one.
 */
function changeKey(runId: string, payload: ItemChangePayload): string {
  const what = JSON.stringify([
    payload.op,
    payload.itemType,
    payload.itemId,
    payload.changes.map((change) => [change.field, change.to]),
  ]);
  return `change:${runId}:${createHash('sha256').update(what).digest('hex').slice(0, 32)}`;
}

/** The patch as the item's own form would send it; a value it refuses is a 400. */
function valid<T>(schema: z.ZodType<T>, patch: Record<string, unknown>): T {
  const parsed = schema.safeParse(patch);
  if (!parsed.success) {
    throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join('; '));
  }
  return parsed.data;
}
