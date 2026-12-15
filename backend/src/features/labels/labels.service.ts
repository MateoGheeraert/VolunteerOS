import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { recordActivity } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database, DbExecutor, Transaction } from '../../db/database.js';
import type { LabelRow } from '../../db/schema/index.js';
import { rethrowUnique } from '../../db/unique-violation.js';
import { assertWritable } from '../events/event-status.js';
import { LabelsRepository } from './labels.repository.js';
import type {
  CreateLabelInput,
  LabelDto,
  LabelUsageDto,
  UpdateLabelInput,
} from './labels.schemas.js';

/** Label names are categories ("Bar", "Catering"), not personal data. */
const LABEL_LOGGED_VALUES = ['name', 'color'] as const;

/**
 * An event's labels, shared by its tasks and budget entries. Every write runs in a transaction
 * and records its activity log entry in that same transaction. Routes have already authorized
 * the event.
 */
@Injectable()
export class LabelsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly labels: LabelsRepository,
  ) {}

  async list(eventIds: string[]): Promise<LabelDto[]> {
    return (await this.labels.list(eventIds)).map(toLabelDto);
  }

  async create(org: OrgContext, access: EventAccess, input: CreateLabelInput): Promise<LabelDto> {
    const created = await this.db.transaction((tx) =>
      this.createInTransaction(tx, org, access, input),
    );
    return toLabelDto(created);
  }

  /** Creates the label inside the caller's transaction (accepting one of Mila's edits). */
  async createInTransaction(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    input: CreateLabelInput,
  ): Promise<LabelRow> {
    const eventId = access.event.id;
    assertWritable(access.event);
    const row = await this.labels.insert(tx, eventId, input).catch(rethrowNameTaken);
    await recordActivity(tx, org, {
      action: 'created',
      entityType: 'label',
      entity: row,
      before: null,
      eventId,
      values: LABEL_LOGGED_VALUES,
    });
    return row;
  }

  async update(
    org: OrgContext,
    access: EventAccess,
    labelId: string,
    input: UpdateLabelInput,
  ): Promise<LabelDto> {
    const updated = await this.db.transaction((tx) =>
      this.updateInTransaction(tx, org, access, labelId, input),
    );
    return toLabelDto(updated);
  }

  /** Updates the label inside the caller's transaction. An empty change writes nothing. */
  async updateInTransaction(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    labelId: string,
    input: UpdateLabelInput,
  ): Promise<LabelRow> {
    const eventId = access.event.id;
    assertWritable(access.event);
    const current = await this.find(eventId, labelId, tx);
    if (Object.keys(input).length === 0) return current;
    const row = await this.labels.update(tx, labelId, input).catch(rethrowNameTaken);
    await recordActivity(tx, org, {
      action: 'updated',
      entityType: 'label',
      entity: row,
      before: current,
      eventId,
      values: LABEL_LOGGED_VALUES,
    });
    return row;
  }

  /** What carries the label, so the app can say what deleting it touches. */
  async usage(access: EventAccess, labelId: string): Promise<LabelUsageDto> {
    await this.find(access.event.id, labelId);
    return this.labels.usage(labelId);
  }

  async remove(org: OrgContext, access: EventAccess, labelId: string): Promise<void> {
    await this.db.transaction((tx) => this.removeInTransaction(tx, org, access, labelId));
  }

  /**
   * Soft-deletes the label and takes it off every task and budget entry, inside the caller's
   * transaction.
   */
  async removeInTransaction(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    labelId: string,
  ): Promise<LabelRow> {
    const eventId = access.event.id;
    assertWritable(access.event);
    await this.find(eventId, labelId, tx);
    await this.labels.unlinkEverywhere(tx, labelId);
    const row = await this.labels.update(tx, labelId, { deletedAt: new Date() });
    await recordActivity(tx, org, {
      action: 'deleted',
      entityType: 'label',
      entity: row,
      eventId,
    });
    return row;
  }

  /** The distinct, sorted label ids, after checking they are live labels of the event. */
  async assertLabels(
    eventId: string,
    labelIds: string[],
    /** The caller's transaction, when it may have created one of the labels. */
    db?: DbExecutor,
  ): Promise<string[]> {
    const unique = [...new Set(labelIds)].sort();
    if ((await this.labels.count(eventId, unique, db)) !== unique.length) {
      throw new BadRequestException('labelIds: unknown label');
    }
    return unique;
  }

  private async find(
    eventId: string,
    labelId: string,
    db: DbExecutor = this.db,
  ): Promise<LabelRow> {
    const row = await this.labels.find(eventId, labelId, db);
    if (!row) throw new NotFoundException('Label not found');
    return row;
  }
}

const rethrowNameTaken = (error: unknown): never =>
  rethrowUnique(error, 'label_event_name_uidx', 'name: a label with this name already exists');

export const toLabelDto = (row: LabelRow): LabelDto => ({
  id: row.id,
  eventId: row.eventId,
  name: row.name,
  color: row.color,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
