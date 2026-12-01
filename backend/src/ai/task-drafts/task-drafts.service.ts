import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import { withSource } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { brusselsDay, todayInBrussels } from '../../common/brussels-time.js';
import type { Database } from '../../db/database.js';
import { member, task, user } from '../../db/schema/index.js';
import { notDeleted } from '../../db/soft-delete.js';
import { assertWritable } from '../../features/events/event-status.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import { AiClient } from '../ai-client.service.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { OUTPUT_LANGUAGE } from '../runs/run-context.js';
import type { CreateDraftTasksInput, TaskDraftDto } from './task-drafts.api-schemas.js';
import { buildTaskDraftContext } from './task-drafts.context.js';
import { taskDraftOutputSchema } from './task-drafts.output-schema.js';
import { planTaskDrafts } from './task-drafts.plan.js';
import { TASK_DRAFTS_PROMPT_VERSION, TASK_DRAFTS_SYSTEM } from './task-drafts.prompt.js';

/**
 * "Help me taken maken": Mila turns the organizer's own list into tasks while they wait, and the
 * organizer creates the ones they keep in one go. Nothing is created before they confirm; the
 * activity log then records the drafting run as the tasks' source.
 *
 * Routes have already authorized the event for 'manage'.
 */
@Injectable()
export class TaskDraftsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ai: AiClient,
    private readonly runs: AiRunsService,
    private readonly tasks: TasksService,
  ) {}

  draft(org: OrgContext, access: EventAccess, text: string): Promise<TaskDraftDto> {
    const { event } = access;
    return this.runs.inline(org, access, 'task_drafting', async (run) => {
      const [members, currentTasks] = await Promise.all([
        this.listMembers(org.organizationId),
        this.listTaskTitles(event.id),
      ]);
      const { prompt, memberRefs } = buildTaskDraftContext({
        language: OUTPUT_LANGUAGE,
        today: todayInBrussels(),
        event: {
          name: event.name,
          startDate: brusselsDay(event.startsAt),
          endDate: brusselsDay(event.endsAt),
        },
        members,
        currentTasks,
        text,
      });
      const { output, model } = await this.ai.generate({
        run,
        feature: 'task_drafting',
        promptVersion: TASK_DRAFTS_PROMPT_VERSION,
        schema: taskDraftOutputSchema,
        system: TASK_DRAFTS_SYSTEM,
        prompt,
      });
      const draft = planTaskDrafts(output, memberRefs, {
        existingTaskTitles: currentTasks.map((row) => row.title),
      });
      return { draft, model, promptVersion: TASK_DRAFTS_PROMPT_VERSION };
    });
  }

  /** Creates the drafted tasks the organizer kept (as they edited them), all or none. */
  async create(
    org: OrgContext,
    access: EventAccess,
    runId: string,
    input: CreateDraftTasksInput,
  ): Promise<void> {
    assertWritable(access.event);
    const run = await this.runs.findDraft(access.event.id, runId, 'task_drafting');
    const scope = withSource(org, { type: 'ai_run', id: run.id });
    await this.db.transaction(async (tx) => {
      for (const item of input.tasks) {
        await this.tasks.createInTransaction(tx, scope, access, item);
      }
    });
  }

  private listMembers(organizationId: string) {
    return this.db
      .select({ userId: user.id, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, organizationId))
      .orderBy(asc(user.name));
  }

  private listTaskTitles(eventId: string) {
    return this.db
      .select({ title: task.title })
      .from(task)
      .where(and(eq(task.eventId, eventId), notDeleted(task)))
      .orderBy(asc(task.createdAt));
  }
}
