import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Job } from 'pg-boss';
import type { Database } from '../../db/database.js';
import type { AiFeature, AiRunRow } from '../../db/schema/index.js';
import { JobsService, willRetry, type JobData } from '../../jobs/jobs.service.js';
import { AllocationRunner } from '../allocation/allocation.runner.js';
import { BudgetReviewRunner } from '../budget-review/budget-review.runner.js';
import { DocumentReviewRunner } from '../document-review/document-review.runner.js';
import { AiUnavailableError } from '../generate-structured.js';
import { PromotionPlanRunner } from '../promotion-plan/promotion-plan.runner.js';
import { ShiftSuggestionsRunner } from '../shift-suggestions/shift-suggestions.runner.js';
import { TaskSuggestionsRunner } from '../task-suggestions/task-suggestions.runner.js';
import { AiRunExecutor } from './ai-run-executor.service.js';
import { AiRunsService } from './ai-runs.service.js';
import type { FeatureRunner, InlineFeature, QueuedFeature } from './feature-runner.js';
import { EventGoneError, RunLostError, RunNotPossibleError } from './run-context.js';

/** Every 10 minutes. */
const SWEEP_CRON = '*/10 * * * *';

const isInline = (feature: AiFeature): feature is InlineFeature =>
  feature === 'task_drafting' || feature === 'rule_drafting';

/**
 * Processes queued AI runs. A run that fails because AI is off or the budget is used up fails
 * right away; any other failure is retried by the queue with backoff, and the run is marked
 * failed after the last attempt. The organizer always keeps the app without new suggestions.
 */
@Injectable()
export class AiRunWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger(AiRunWorker.name);
  /** A new queued feature doesn't compile without its runner. */
  private readonly runners: Record<QueuedFeature, FeatureRunner>;

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly jobs: JobsService,
    private readonly runs: AiRunsService,
    private readonly executor: AiRunExecutor,
    taskSuggestions: TaskSuggestionsRunner,
    promotionPlan: PromotionPlanRunner,
    shiftSuggestions: ShiftSuggestionsRunner,
    allocation: AllocationRunner,
    budgetReview: BudgetReviewRunner,
    documentReview: DocumentReviewRunner,
  ) {
    this.runners = {
      task_suggestions: taskSuggestions,
      promotion_plan: promotionPlan,
      shift_suggestions: shiftSuggestions,
      allocation,
      budget_review: budgetReview,
      document_review: documentReview,
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.jobs.work('aiRun', (data, job) => this.handle(data, job));
    await this.jobs.work('aiRunSweep', async () => {
      const failed = await this.runs.failLost();
      if (failed > 0) this.logger.warn(`Failed ${failed} lost AI runs`);
    });
    await this.jobs.schedule('aiRunSweep', SWEEP_CRON, {});
  }

  /** Public so tests and scripts can process a run without the queue. */
  async handle(data: JobData['aiRun'], job?: Job<JobData['aiRun']>): Promise<void> {
    const run = await this.runs.claim(data.runId, { takeOver: (job?.retryCount ?? 0) > 0 });
    if (!run) return;
    try {
      await this.executor.execute(run, this.runnerOf(run));
    } catch (error) {
      if (error instanceof RunLostError) {
        this.logger.warn(`AI run ${run.id}: ${error.message}`);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      // AiClient already retried and fell back, so its errors are final, as is a deleted event
      // or a run that isn't possible any more. Only unexpected errors (the database, a bug) are
      // worth another attempt.
      const final =
        error instanceof AiUnavailableError ||
        error instanceof EventGoneError ||
        error instanceof RunNotPossibleError;
      const retry = !final && job !== undefined && willRetry('aiRun', job);
      if (retry) {
        await this.runs.setStatus(this.db, run, 'queued', { error: message });
        throw error;
      }
      this.logger.warn(`AI run ${run.id} failed: ${message}`);
      await this.runs.fail(this.db, run, error);
    }
  }

  private runnerOf({ feature }: AiRunRow): FeatureRunner {
    if (isInline(feature) || feature === 'mila_chat') {
      throw new RunNotPossibleError(`${feature} runs are not queued`);
    }
    return this.runners[feature];
  }
}
