import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { brusselsDay } from '../../common/brussels-time.js';
import type { Database, DbExecutor, Transaction } from '../../db/database.js';
import { task, type EventRow } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import {
  CHEAP_ACTION_MAX_CENTS,
  promotionBudget,
  promotionGuardFor,
  sizeBand,
} from '../../features/promotion/promotion-rules.js';
import { PromotionRepository } from '../../features/promotion/promotion.repository.js';
import type { Ask, FeatureRunner, RunContext } from '../runs/feature-runner.js';
import { eventForPrompt, OUTPUT_LANGUAGE, RunNotPossibleError } from '../runs/run-context.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import { catalogFor } from './promotion-catalog.js';
import {
  buildPromotionPlanContext,
  type PromotionBudgetLineInput,
  type PromotionPlanContext,
} from './promotion-plan.context.js';
import {
  promotionPlanOutputSchema,
  type PromotionPlanOutput,
} from './promotion-plan.output-schema.js';
import {
  decidedActions,
  excludedCatalogKeys,
  onlyAskedActions,
  planPromotionActions,
} from './promotion-plan.plan.js';
import { promotionPlanPrompt } from './promotion-plan.prompt.js';

interface Loaded extends PromotionPlanContext {
  /** What is left of the promotion budget; null without one. */
  availableCents: number | null;
}

/**
 * Mila's promotion plan (docs/info.md §7.11): the event, its Publiek, the catalogue actions that
 * fit and last year's promotion. A new plan replaces the open actions; accepted ones stay as they
 * are, and rejected ones too unless the organizer asks for them again.
 */
@Injectable()
export class PromotionPlanRunner implements FeatureRunner<Loaded, PromotionPlanOutput> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly promotion: PromotionRepository,
    private readonly suggestions: AiSuggestionsRepository,
  ) {}

  async load({ run, event, previousEdition, today }: RunContext): Promise<Loaded> {
    const audience = await this.promotion.findAudience(event.id);
    const guard = promotionGuardFor(event, audience);
    // The request checked this too; the Publiek may have changed while the run was queued.
    if (guard.state !== 'ready' || !audience) {
      throw new RunNotPossibleError(`promotion plan not possible: ${guard.state}`);
    }

    const [promotionTasks, earlier, previousHistory] = await Promise.all([
      this.promotion.listPromotionTasks(event.id),
      this.suggestions.listOfKind(event.id, 'promo_action'),
      previousEdition ? this.history(previousEdition) : Promise.resolve(null),
    ]);
    const promotionLines = await this.promotion.listPromotionBudgetLines(
      event.id,
      promotionTasks.map((row) => row.id),
    );
    const budget = promotionBudget(audience.promotionBudgetCents, promotionLines);
    const decided = earlier.filter((row) => row.status === 'accepted' || row.status === 'rejected');
    const context = buildPromotionPlanContext({
      language: OUTPUT_LANGUAGE,
      today,
      event: eventForPrompt(event),
      audience: {
        audiences: audience.audiences,
        description: audience.description,
        ageMin: audience.ageMin,
        ageMax: audience.ageMax,
        region: audience.region,
        entryPriceCents: audience.entryPriceCents,
        pitch: audience.pitch,
      },
      sizeBand: sizeBand(event.expectedAttendance),
      lastMinute: guard.lastMinute,
      budget,
      cheapMaxCents: CHEAP_ACTION_MAX_CENTS,
      catalog: catalogFor({
        audiences: audience.audiences,
        sizeBand: sizeBand(event.expectedAttendance),
        lastMinute: guard.lastMinute,
        availableCents: budget.availableCents,
        cheapMaxCents: CHEAP_ACTION_MAX_CENTS,
        excludedKeys: excludedCatalogKeys(decidedActions(earlier), Boolean(run.instruction)),
      }),
      previousEdition: previousHistory,
      currentPromotionTasks: promotionTasks.map((row) => ({
        id: row.id,
        title: row.title,
        dueDate: row.dueDate,
        status: row.status,
      })),
      earlierSuggestions: decided.map((row) => ({ title: row.title, status: row.status })),
      instruction: run.instruction,
    });
    return { ...context, availableCents: budget.availableCents };
  }

  generate(ask: Ask, { prompt }: Loaded, { run }: RunContext): Promise<PromotionPlanOutput> {
    return ask({
      ...promotionPlanPrompt(Boolean(run.instruction), run.onlyRequest),
      schema: promotionPlanOutputSchema,
      prompt,
    });
  }

  async persist(
    tx: Transaction,
    { run, event, today, owner }: RunContext,
    { refs, catalogRefs, availableCents }: Loaded,
    output: PromotionPlanOutput,
  ) {
    const plan = planPromotionActions(output, refs, catalogRefs, {
      eventStartDate: brusselsDay(event.startsAt),
      today,
      availableCents,
      cheapMaxCents: CHEAP_ACTION_MAX_CENTS,
      existingTaskTitles: await this.listTaskTitles(event.id, tx),
      ...decidedActions(await this.suggestions.listOfKind(event.id, 'promo_action', tx)),
    });
    // Only what was asked: only the actions citing the request, and the plan's other open actions
    // stay as they are.
    const suggestions = run.onlyRequest ? onlyAskedActions(plan.suggestions) : plan.suggestions;
    if (!run.onlyRequest) await this.suggestions.dismissPending(tx, event.id, ['promo_action']);
    await this.suggestions.upsert(
      tx,
      suggestions.map((suggestion) => ({ ...suggestion, ...owner })),
      // The planner only lets a rejected action through when the organizer asked for it.
      { reopenRejected: true, refreshPending: Boolean(run.instruction) },
    );
    return plan.dropped;
  }

  /** What the previous edition did for promotion, and how it went. */
  private async history(previous: EventRow) {
    const tasks = await this.promotion.listPromotionTasks(previous.id);
    const lines = await this.promotion.listPromotionBudgetLines(
      previous.id,
      tasks.map((row) => row.id),
    );
    const toLine = (line: (typeof lines)[number]): PromotionBudgetLineInput => ({
      title: line.title,
      estimatedCents: line.estimatedCents,
      actualCents: line.actualCents,
      notes: line.notes,
    });
    const taskIds = new Set(tasks.map((row) => row.id));
    return {
      id: previous.id,
      name: previous.name,
      startDate: brusselsDay(previous.startsAt),
      expectedAttendance: previous.expectedAttendance,
      actualAttendance: previous.actualAttendance,
      retrospective: previous.retrospective,
      promotionTasks: tasks.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        status: row.status,
        dueDate: row.dueDate,
        budgetLines: lines.filter((line) => line.taskId === row.id).map(toLine),
      })),
      otherBudgetLines: lines
        .filter((line) => line.taskId === null || !taskIds.has(line.taskId))
        .map(toLine),
    };
  }

  private async listTaskTitles(eventId: string, db: DbExecutor): Promise<string[]> {
    const rows = await db
      .select({ title: task.title })
      .from(task)
      .where(and(eq(task.eventId, eventId), notDeleted(task)));
    return rows.map((row) => row.title);
  }
}
