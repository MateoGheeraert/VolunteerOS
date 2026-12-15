import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Database, DbExecutor, Transaction } from '../../db/database.js';
import { budgetEntry, budgetEntryLabelLink, label, supplier, task } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import type { Ask, FeatureRunner, RunContext } from '../runs/feature-runner.js';
import { eventForPrompt, OUTPUT_LANGUAGE } from '../runs/run-context.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import {
  buildBudgetReviewContext,
  type BudgetReviewContext,
  type ReviewBudgetLine,
} from './budget-review.context.js';
import {
  budgetReviewOutputSchema,
  type BudgetReviewOutput,
} from './budget-review.output-schema.js';
import { labelIdsByName, listEventLabels } from '../shared/event-labels.js';
import { onlyAsked, planBudgetReview } from './budget-review.plan.js';
import { budgetReviewPrompt } from './budget-review.prompt.js';

/**
 * "Mila, bekijk mijn begroting": the event's budget, its previous edition's and its tasks become
 * missing lines and an insight. A new review replaces the lines still open (added or rejected ones
 * stay) and the insight, so the budget shows one review at a time.
 */
@Injectable()
export class BudgetReviewRunner implements FeatureRunner<BudgetReviewContext, BudgetReviewOutput> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly suggestions: AiSuggestionsRepository,
  ) {}

  async load({ run, event, previousEdition, today }: RunContext): Promise<BudgetReviewContext> {
    const [currentLines, previousLines, tasks, earlier, labels] = await Promise.all([
      this.listLines(event.id),
      previousEdition ? this.listLines(previousEdition.id) : Promise.resolve([]),
      this.listTasks(event.id),
      this.suggestions.listForEvent(event.id, ['budget_line']),
      listEventLabels(this.db, event.id),
    ]);
    return buildBudgetReviewContext({
      language: OUTPUT_LANGUAGE,
      today,
      event: eventForPrompt(event),
      previousEdition: previousEdition
        ? {
            id: previousEdition.id,
            name: previousEdition.name,
            actualAttendance: previousEdition.actualAttendance,
            expectedAttendance: previousEdition.expectedAttendance,
            retrospective: previousEdition.retrospective,
            lines: previousLines,
          }
        : null,
      currentLines,
      tasks,
      // Open lines are replaced by this review, so only decided ones are "suggested before".
      earlierSuggestions: earlier
        .filter((row) => row.status === 'accepted' || row.status === 'rejected')
        .map((row) => ({ title: row.title, status: row.status })),
      instruction: run.instruction,
      labels: labels.map((row) => row.name),
    });
  }

  generate(
    ask: Ask,
    { prompt }: BudgetReviewContext,
    { run }: RunContext,
  ): Promise<BudgetReviewOutput> {
    return ask({
      ...budgetReviewPrompt(Boolean(run.instruction), run.onlyRequest),
      schema: budgetReviewOutputSchema,
      prompt,
    });
  }

  async persist(
    tx: Transaction,
    { run, event, previousEdition, owner }: RunContext,
    { refs, records, insight }: BudgetReviewContext,
    output: BudgetReviewOutput,
  ) {
    const lines = await this.listLines(event.id, tx);
    const labels = await listEventLabels(tx, event.id);
    const plan = planBudgetReview(
      run.onlyRequest ? onlyAsked(output) : output,
      refs,
      records,
      insight,
      {
        existingTitles: lines.map((line) => line.title),
        request: run.instruction,
        labelIdsByName: labelIdsByName(labels),
        previousEditionName: previousEdition?.name ?? null,
        previousAttendance: previousEdition?.actualAttendance ?? null,
        expectedAttendance: event.expectedAttendance,
      },
    );

    // Only what was asked: the review's other open lines and its insight stay as they are.
    if (!run.onlyRequest) {
      await this.suggestions.dismissPending(tx, event.id, ['budget_line', 'budget_insight']);
    }
    // `asked`: the rows answer what the organizer asks now, so they replace a rejected or still
    // open one with the same title.
    const save = (rows: ((typeof plan.lines)[number] | typeof plan.insight)[], asked: boolean) =>
      this.suggestions.upsert(
        tx,
        rows.map((row) => ({ ...row, ...owner })),
        { reopenRejected: asked, refreshPending: asked },
      );
    // Only the lines the organizer asked for in so many words come back when rejected before;
    // the rest of the review keeps respecting "Niet nodig".
    const isAsked = (line: (typeof plan.lines)[number]) =>
      line.citations.some((citation) => citation.type === 'request');
    await save(
      plan.lines.filter((line) => !isAsked(line)),
      false,
    );
    await save(plan.lines.filter(isAsked), true);
    // An insight put away ("Verbergen") comes back with the next review.
    if (!run.onlyRequest) await save([plan.insight], true);
    return plan.dropped;
  }

  /** The event's budget lines with their label names and supplier, oldest first. */
  private async listLines(eventId: string, db: DbExecutor = this.db): Promise<ReviewBudgetLine[]> {
    const rows = await db
      .select({ entry: budgetEntry, supplier })
      .from(budgetEntry)
      .leftJoin(supplier, eq(supplier.id, budgetEntry.supplierId))
      .where(and(eq(budgetEntry.eventId, eventId), notDeleted(budgetEntry)))
      .orderBy(asc(budgetEntry.createdAt));
    const ids = rows.map((row) => row.entry.id);
    const links =
      ids.length === 0
        ? []
        : await db
            .select({ entryId: budgetEntryLabelLink.budgetEntryId, name: label.name })
            .from(budgetEntryLabelLink)
            .innerJoin(label, eq(label.id, budgetEntryLabelLink.labelId))
            .where(
              and(
                inArray(budgetEntryLabelLink.budgetEntryId, ids),
                notDeleted(budgetEntryLabelLink),
                notDeleted(label),
              ),
            );
    return rows.map(({ entry, supplier: linked }) => ({
      id: entry.id,
      type: entry.type,
      title: entry.title,
      estimatedCents: entry.estimatedCents,
      actualCents: entry.actualCents,
      notes: entry.notes,
      labels: links.filter((link) => link.entryId === entry.id).map((link) => link.name),
      supplier: linked
        ? { id: linked.id, name: linked.name, archived: linked.archivedAt !== null }
        : null,
    }));
  }

  /** The event's tasks, and whether a budget line links to each. */
  private async listTasks(eventId: string) {
    const [tasks, linked] = await Promise.all([
      this.db
        .select({ id: task.id, title: task.title })
        .from(task)
        .where(and(eq(task.eventId, eventId), notDeleted(task)))
        .orderBy(asc(task.createdAt)),
      this.db
        .select({ taskId: budgetEntry.taskId })
        .from(budgetEntry)
        .where(
          and(
            eq(budgetEntry.eventId, eventId),
            notDeleted(budgetEntry),
            isNotNull(budgetEntry.taskId),
          ),
        ),
    ]);
    const withLine = new Set(linked.map((row) => row.taskId));
    return tasks.map((row) => ({ ...row, hasBudgetLine: withLine.has(row.id) }));
  }
}
