import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database, DbExecutor, Transaction } from '../../db/database.js';
import {
  aiRun,
  type AiFeature,
  type AiRunFailureReason,
  type AiRunRow,
  type AiRunStatus,
  type AiTrigger,
} from '../../db/schema/index.js';
import { assertWritable } from '../../features/events/event-status.js';
import { JobsService } from '../../jobs/jobs.service.js';
import { LiveUpdatesService } from '../../jobs/live-updates.service.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { AiUnavailableError } from '../generate-structured.js';
import type { InlineFeature, QueuedFeature } from './feature-runner.js';
import { RunLostError } from './run-context.js';

/**
 * This long after it last started (or was queued) an unfinished run counts as lost: well beyond
 * one attempt of its job and the wait for the next (see QUEUES.aiRun).
 */
const STUCK_AFTER_MS = 30 * 60_000;

/**
 * Why Mila can't be asked right now. The 409's message starts with it (`run_busy: …`), like the
 * other conflicts the frontend tells apart.
 */
export type AiRefusal = 'run_busy' | 'unavailable' | 'cap_reached';
const refuse = (reason: AiRefusal, explanation: string) =>
  new ConflictException(`${reason}: ${explanation}`);
const unavailable = () => refuse('unavailable', 'AI is not available');
const runBusy = () =>
  refuse('run_busy', 'Mila is already working on another request of this kind for this event');

/** What the organizer is told about a run that failed with `error`. */
export function failureReasonOf(error: unknown): AiRunFailureReason {
  if (!(error instanceof AiUnavailableError)) return 'failed';
  return error.reason === 'cap_reached' ? 'cap_reached' : 'unavailable';
}

export function toRunDto(run: AiRunRow): AiRunDto {
  return {
    id: run.id,
    feature: run.feature,
    trigger: run.trigger,
    status: run.status,
    failureReason: run.failureReason,
    dropped: run.dropped,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}

export interface RunRequest {
  organizationId: string;
  eventId: string;
  feature: AiFeature;
  trigger: AiTrigger;
  requestedByUserId: string | null;
  /** What the organizer asked of the run, for features that take an instruction. */
  instruction?: string | null;
  /** Only what the instruction asks for; see `aiRun.onlyRequest`. */
  onlyRequest?: boolean;
}

/**
 * Starts AI runs and keeps their state. A queued run's row and its job are written in one
 * transaction (the caller's, when it passes one), so a run is queued exactly when the change that
 * caused it commits. An event never has two unfinished runs of the same feature: asking the same
 * again returns the one already queued.
 *
 * A run's `startedAt` tells its attempts apart: whoever claimed it may only save its result and
 * move it on while `startedAt` is still theirs, so a worker that lost the run changes nothing.
 */
@Injectable()
export class AiRunsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly availability: AiAvailability,
    private readonly jobs: JobsService,
    private readonly live: LiveUpdatesService,
  ) {}

  /**
   * The organizer asks Mila for a queued feature: the run that is queued, or the unfinished one
   * already there. 409 when the event is archived, AI is off or Mila is busy with another
   * instruction.
   */
  async request(
    org: OrgContext,
    access: EventAccess,
    feature: QueuedFeature,
    /** What she should take into account, for features that take an instruction. */
    instruction?: string,
    /** Propose only what the instruction asks for (Mila's chat); needs an instruction. */
    onlyRequest = false,
  ): Promise<AiRunDto> {
    assertWritable(access.event);
    const run = await this.enqueue({
      organizationId: org.organizationId,
      eventId: access.event.id,
      feature,
      trigger: 'on_demand',
      requestedByUserId: org.userId,
      instruction: instruction || null,
      // Task suggestions already keep to a request: the flag would only make two runs for the same
      // words refuse each other as busy.
      onlyRequest: Boolean(instruction) && onlyRequest && feature !== 'task_suggestions',
    });
    if (!run) throw unavailable();
    return toRunDto(run);
  }

  /**
   * Carries out a run the organizer waits for (drafting): no job, `work` does it here. The run
   * row books its usage and is the source of what is created from the draft. 409 when the event
   * is archived, AI is off, Mila is busy with another draft for the event, or she couldn't answer.
   */
  async inline<T extends object>(
    org: OrgContext,
    access: EventAccess,
    feature: InlineFeature,
    work: (run: AiRunRow) => Promise<{ draft: T; model: string; promptVersion: string }>,
  ): Promise<T & { runId: string }> {
    assertWritable(access.event);
    if (!this.availability.enabled) throw unavailable();
    const run = await this.startInline({
      organizationId: org.organizationId,
      eventId: access.event.id,
      feature,
      trigger: 'on_demand',
      requestedByUserId: org.userId,
    });
    if (!run) throw runBusy();
    try {
      const { draft, model, promptVersion } = await work(run);
      await this.setStatus(this.db, run, 'succeeded', { model, promptVersion });
      return { ...draft, runId: run.id };
    } catch (error) {
      await this.fail(this.db, run, error);
      if (error instanceof AiUnavailableError) {
        throw refuse(error.reason === 'cap_reached' ? 'cap_reached' : 'unavailable', error.message);
      }
      throw error;
    }
  }

  /** A finished drafting run of the event, to create something from; 404 otherwise. */
  async findDraft(eventId: string, runId: string, feature: InlineFeature): Promise<AiRunRow> {
    const [run] = await this.db
      .select()
      .from(aiRun)
      .where(
        and(
          eq(aiRun.id, runId),
          eq(aiRun.eventId, eventId),
          eq(aiRun.feature, feature),
          eq(aiRun.status, 'succeeded'),
        ),
      )
      .limit(1);
    if (!run) throw new NotFoundException('Draft not found');
    return run;
  }

  /**
   * The queued run, the unfinished one already there, or null when AI is off. 409 when the
   * unfinished run was asked something else: answering with it would drop the new instruction.
   */
  async enqueue(request: RunRequest, tx?: Transaction): Promise<AiRunRow | null> {
    if (!this.availability.enabled) return null;
    if (!tx) return this.db.transaction((own) => this.enqueue(request, own));

    await this.failStuck(tx, request);
    // The partial unique index keeps one unfinished run per event and feature, also when two
    // requests race; doing nothing on conflict keeps the caller's transaction usable.
    const [run] = await tx.insert(aiRun).values(request).onConflictDoNothing().returning();
    if (!run) {
      const [unfinished] = await tx.select().from(aiRun).where(this.unfinishedOf(request)).limit(1);
      if (
        unfinished &&
        (unfinished.instruction !== (request.instruction ?? null) ||
          unfinished.onlyRequest !== (request.onlyRequest ?? false))
      ) {
        throw runBusy();
      }
      // It ended in between: there is room now.
      return unfinished ?? this.enqueue(request, tx);
    }
    await this.jobs.send('aiRun', { runId: run.id }, { tx });
    await this.live.publish(tx, {
      type: 'ai_run',
      eventId: request.eventId,
      runId: run.id,
      status: 'queued',
    });
    return run;
  }

  /** Null while another run of the feature is busy for the event. */
  private startInline(request: RunRequest): Promise<AiRunRow | null> {
    return this.db.transaction(async (tx) => {
      await this.failStuck(tx, request);
      const [run] = await tx
        .insert(aiRun)
        .values({ ...request, status: 'running', startedAt: new Date() })
        .onConflictDoNothing()
        .returning();
      return run ?? null;
    });
  }

  /**
   * A run unfinished for much longer than its job may take was lost (the process stopped during
   * its last attempt, or during a drafting call). Without this, it would block every later run
   * of the event.
   */
  private failStuck(tx: Transaction, request: RunRequest): Promise<number> {
    return this.failUnfinished(tx, this.unfinishedOf(request));
  }

  /** Fails every lost run, so a page never keeps waiting for one. Returns how many there were. */
  failLost(): Promise<number> {
    return this.failUnfinished(this.db, inArray(aiRun.status, ['queued', 'running']));
  }

  private async failUnfinished(db: DbExecutor, which: SQL | undefined): Promise<number> {
    const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
    const stuck = await db
      .update(aiRun)
      .set({
        status: 'failed',
        failureReason: 'failed',
        error: 'lost: no result in time',
        finishedAt: new Date(),
      })
      .where(
        and(
          which,
          sql`coalesce(${aiRun.startedAt}, ${aiRun.createdAt}) < ${stuckBefore}::timestamptz`,
        ),
      )
      .returning();
    for (const run of stuck) {
      await this.live.publish(db, {
        type: 'ai_run',
        eventId: run.eventId,
        runId: run.id,
        status: 'failed',
      });
    }
    return stuck.length;
  }

  private unfinishedOf(request: RunRequest) {
    return and(
      eq(aiRun.eventId, request.eventId),
      eq(aiRun.feature, request.feature),
      inArray(aiRun.status, ['queued', 'running']),
    );
  }

  /**
   * Marks a run running, for one worker only: undefined when another worker is busy with it or it
   * ended, so a job delivered twice never runs the model twice. With `takeOver` (the queue retries
   * the job, so its earlier attempt stopped) a running run is claimed too.
   */
  async claim(runId: string, { takeOver }: { takeOver: boolean }): Promise<AiRunRow | undefined> {
    const [run] = await this.db
      .update(aiRun)
      .set({ status: 'running', startedAt: new Date() })
      .where(
        and(
          eq(aiRun.id, runId),
          inArray(aiRun.status, takeOver ? ['queued', 'running'] : ['queued']),
        ),
      )
      .returning();
    if (run) {
      await this.live.publish(this.db, {
        type: 'ai_run',
        eventId: run.eventId,
        runId: run.id,
        status: 'running',
      });
    }
    return run;
  }

  /** Throws unless the run is still the caller's; locks it until the transaction ends. */
  async assertClaimed(tx: Transaction, run: AiRunRow): Promise<void> {
    const [row] = await tx
      .select({ id: aiRun.id })
      .from(aiRun)
      .where(this.claimOf(run))
      .for('update');
    if (!row) throw new RunLostError();
  }

  private claimOf(run: AiRunRow) {
    return and(
      eq(aiRun.id, run.id),
      eq(aiRun.status, 'running'),
      run.startedAt ? eq(aiRun.startedAt, run.startedAt) : isNull(aiRun.startedAt),
    );
  }

  /** The event's latest run of each feature, newest first. */
  latestForEvent(eventId: string): Promise<AiRunRow[]> {
    return this.db
      .selectDistinctOn([aiRun.feature])
      .from(aiRun)
      .where(eq(aiRun.eventId, eventId))
      .orderBy(aiRun.feature, desc(aiRun.createdAt));
  }

  /** The event's latest run of one feature. */
  async latest(eventId: string, feature: AiFeature): Promise<AiRunRow | undefined> {
    const [run] = await this.db
      .select()
      .from(aiRun)
      .where(and(eq(aiRun.eventId, eventId), eq(aiRun.feature, feature)))
      .orderBy(desc(aiRun.createdAt))
      .limit(1);
    return run;
  }

  /** Marks the run failed because of `error`, with the reason organizers see. */
  fail(db: DbExecutor, run: AiRunRow, error: unknown): Promise<void> {
    return this.write(db, run, 'failed', {
      failureReason: failureReasonOf(error),
      error: error instanceof Error ? error.message : String(error),
    });
  }

  /** Moves the run on; a failed run goes through `fail`, which says why. */
  setStatus(
    db: DbExecutor,
    run: AiRunRow,
    status: Exclude<AiRunStatus, 'failed' | 'running'>,
    details: Partial<Pick<AiRunRow, 'model' | 'promptVersion' | 'error' | 'dropped'>> = {},
  ): Promise<void> {
    return this.write(db, run, status, details);
  }

  private async write(
    db: DbExecutor,
    run: AiRunRow,
    status: AiRunStatus,
    details: Partial<
      Pick<AiRunRow, 'model' | 'promptVersion' | 'error' | 'failureReason' | 'dropped'>
    >,
  ): Promise<void> {
    const written = await db
      .update(aiRun)
      .set({
        status,
        // What an earlier attempt ran into doesn't matter once this one is further.
        error: null,
        ...details,
        ...(status === 'succeeded' || status === 'failed' ? { finishedAt: new Date() } : {}),
      })
      .where(this.claimOf(run))
      .returning({ id: aiRun.id });
    if (written.length === 0) return;
    await this.live.publish(db, { type: 'ai_run', eventId: run.eventId, runId: run.id, status });
  }
}
