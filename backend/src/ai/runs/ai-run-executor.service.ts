import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { todayInBrussels } from '../../common/brussels-time.js';
import type { Database, DbExecutor } from '../../db/database.js';
import type { AiRunRow, EventRow } from '../../db/schema/index.js';
import { isReadOnly } from '../../features/events/event-status.js';
import { LiveUpdatesService } from '../../jobs/live-updates.service.js';
import { toDroppedItems } from '../ai.types.js';
import { AiClient } from '../ai-client.service.js';
import { AiRunsService } from './ai-runs.service.js';
import type { Ask, FeatureRunner, RunContext } from './feature-runner.js';
import { EventGoneError, findEvent, RunNotPossibleError } from './run-context.js';

/** The run's model and prompt version when no model answered (an allocation without notes). */
const NO_MODEL = 'none';

/** Carries out one queued run with its feature's runner; the same steps for every feature. */
@Injectable()
export class AiRunExecutor {
  private readonly logger = new Logger(AiRunExecutor.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ai: AiClient,
    private readonly runs: AiRunsService,
    private readonly live: LiveUpdatesService,
  ) {}

  /**
   * Saves the result and marks the run succeeded in one transaction: a run that stops halfway
   * leaves nothing behind, and a finished one is never carried out again.
   */
  async execute(run: AiRunRow, runner: FeatureRunner): Promise<void> {
    const event = await this.openEvent(this.db, run);
    const context: RunContext = {
      run,
      event,
      previousEdition: event.previousEditionId
        ? await findEvent(this.db, run.organizationId, event.previousEditionId)
        : undefined,
      today: todayInBrussels(),
      owner: { organizationId: run.organizationId, eventId: run.eventId, runId: run.id },
    };

    let produced = { model: NO_MODEL, promptVersion: NO_MODEL };
    const ask: Ask = async (request) => {
      const result = await this.ai.generate({ ...request, run, feature: run.feature });
      produced = { model: result.model, promptVersion: request.promptVersion };
      return result.output;
    };

    const loaded = await runner.load(context);
    const output = await runner.generate(ask, loaded, context);
    const dropped = await this.db.transaction(async (tx) => {
      await this.runs.assertClaimed(tx, run);
      const fresh = { ...context, event: await this.openEvent(tx, run) };
      const leftOut = await runner.persist(tx, fresh, loaded, output);
      const again = await runner.lookAgain?.(tx, fresh);
      await this.runs.setStatus(tx, run, 'succeeded', {
        ...produced,
        dropped: toDroppedItems(leftOut),
      });
      if (again) {
        const { organizationId, eventId, feature } = run;
        await this.runs.enqueue({ organizationId, eventId, feature, ...again }, tx);
      }
      await this.live.publish(tx, { type: 'ai_suggestions', eventId: run.eventId });
      return leftOut;
    });
    if (dropped.length > 0) {
      this.logger.log(`Run ${run.id} dropped ${JSON.stringify(dropped)}`);
    }
  }

  /** The run's event, unless it is gone or can't change any more. */
  private async openEvent(db: DbExecutor, run: AiRunRow): Promise<EventRow> {
    const event = await findEvent(db, run.organizationId, run.eventId);
    if (!event) throw new EventGoneError();
    if (isReadOnly(event.status)) throw new RunNotPossibleError('The event was archived');
    return event;
  }
}
