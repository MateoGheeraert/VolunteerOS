import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import { brusselsDay } from '../../common/brussels-time.js';
import type { Database, DbExecutor, Transaction } from '../../db/database.js';
import { task, type AiMemoryRow } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import { AI_EVENT_FIELDS, questionAnswerSchema } from '../ai.types.js';
import type { Ask, FeatureRunner, RunContext } from '../runs/feature-runner.js';
import { eventForPrompt, OUTPUT_LANGUAGE } from '../runs/run-context.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import {
  buildTaskSuggestionContext,
  type TaskSuggestionContext,
} from './task-suggestions.context.js';
import {
  taskSuggestionOutputSchema,
  type TaskSuggestionOutput,
} from './task-suggestions.output-schema.js';
import {
  planTaskSuggestions,
  staleSuggestionKeys,
  type PlanState,
} from './task-suggestions.plan.js';
import { labelIdsByName, listEventLabels } from '../shared/event-labels.js';
import { taskSuggestionsPrompt } from './task-suggestions.prompt.js';

interface Loaded extends TaskSuggestionContext {
  memories: AiMemoryRow[];
}

/**
 * What tasks the event still misses, from its previous edition, its tasks and what Mila remembers.
 * New suggestions are added to the open ones; those whose cause went away are closed.
 */
@Injectable()
export class TaskSuggestionsRunner implements FeatureRunner<Loaded, TaskSuggestionOutput> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly suggestions: AiSuggestionsRepository,
  ) {}

  async load({ run, event, previousEdition, today }: RunContext): Promise<Loaded> {
    // Once, on the event's first run: later runs must not bring back memories an admin deleted.
    if (previousEdition && run.trigger === 'event_created') {
      await this.suggestions.copyEditionMemories(
        this.db,
        run.organizationId,
        previousEdition.id,
        event.id,
      );
    }
    const [currentTasks, previousTasks, memories, earlier, labels] = await Promise.all([
      this.listTasks(event.id),
      previousEdition ? this.listTasks(previousEdition.id) : Promise.resolve([]),
      this.suggestions.listMemoriesFor(run.organizationId, event.id),
      this.suggestions.listForEvent(event.id, ['task_suggestion', 'question', 'update_event']),
      listEventLabels(this.db, event.id),
    ]);
    const context = buildTaskSuggestionContext({
      language: OUTPUT_LANGUAGE,
      today,
      event: eventForPrompt(event),
      previousEdition: previousEdition
        ? {
            id: previousEdition.id,
            name: previousEdition.name,
            startDate: brusselsDay(previousEdition.startsAt),
            actualAttendance: previousEdition.actualAttendance,
            retrospective: previousEdition.retrospective,
            tasks: previousTasks,
          }
        : null,
      currentTasks,
      memories: memories.map((memory) => ({
        id: memory.id,
        content: memory.content,
        scope: memory.eventId ? 'event' : 'organization',
        copiedFromPreviousEdition: memory.copiedFromId !== null,
      })),
      answeredQuestions: earlier
        .filter((row) => row.kind === 'question' && row.answer)
        .map((row) => ({
          question: row.title,
          answer: questionAnswerSchema.parse(row.answer).text,
        })),
      earlierSuggestions: earlier
        .filter((row) => row.kind === 'task_suggestion')
        .map((row) => ({ title: row.title, status: row.status })),
      instruction: run.instruction,
      labels: labels.map((row) => row.name),
    });
    return { ...context, memories };
  }

  generate(ask: Ask, { prompt }: Loaded, { run }: RunContext): Promise<TaskSuggestionOutput> {
    return ask({
      ...taskSuggestionsPrompt(Boolean(run.instruction)),
      schema: taskSuggestionOutputSchema,
      prompt,
    });
  }

  async persist(
    tx: Transaction,
    { run, event, today, owner }: RunContext,
    { refs, memories }: Loaded,
    output: TaskSuggestionOutput,
  ) {
    const [tasks, pending] = [
      await this.listTasks(event.id, tx),
      await this.suggestions.listPending(event.id, tx),
    ];
    const current = {
      existingTaskTitles: tasks.map((row) => row.title),
      emptyEventFields: AI_EVENT_FIELDS.filter(
        (field) => event[field] === null || event[field] === '',
      ),
    };
    const stale = new Set(
      staleSuggestionKeys(
        pending.map((row) => row.dedupKey),
        current,
      ),
    );
    const state: PlanState = {
      ...current,
      eventStartDate: brusselsDay(event.startsAt),
      today,
      openQuestionCount: pending.filter((row) => row.kind === 'question').length,
      openTaskKeys: new Set(
        pending
          .filter((row) => row.kind === 'task_suggestion' && !stale.has(row.dedupKey))
          .map((row) => row.dedupKey),
      ),
      existingMemoryContents: memories.map((memory) => memory.content),
      labelIdsByName: labelIdsByName(await listEventLabels(tx, event.id)),
    };
    const plan = planTaskSuggestions(output, refs, state);

    await this.suggestions.dismissStale(tx, event.id, [...stale]);
    // A task turned down earlier may come back when the organizer asks for it.
    await this.suggestions.upsert(
      tx,
      plan.suggestions.map((suggestion) => ({ ...suggestion, ...owner })),
      { reopenRejected: Boolean(run.instruction), refreshPending: Boolean(run.instruction) },
    );
    await this.suggestions.insertMemories(
      tx,
      plan.memories.map(({ scope, ...memory }) => ({
        ...memory,
        ...owner,
        eventId: scope === 'event' ? event.id : null,
        source: 'inference',
      })),
    );
    return plan.dropped;
  }

  /** A question answered during the call: the prompt didn't have the answer yet. */
  async lookAgain(tx: Transaction, { run, event }: RunContext) {
    const answered = (await this.suggestions.listOfKind(event.id, 'question', tx)).find(
      (row) => row.answer && row.resolvedAt && run.startedAt && row.resolvedAt > run.startedAt,
    );
    if (!answered) return null;
    return {
      trigger: 'question_answered' as const,
      requestedByUserId: answered.resolvedByUserId,
    };
  }

  private listTasks(eventId: string, db: DbExecutor = this.db) {
    return db
      .select({
        id: task.id,
        title: task.title,
        description: task.description,
        priority: task.priority,
        status: task.status,
        dueDate: task.dueDate,
      })
      .from(task)
      .where(and(eq(task.eventId, eventId), notDeleted(task)))
      .orderBy(asc(task.createdAt));
  }
}
