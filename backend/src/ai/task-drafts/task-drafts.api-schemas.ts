import { z } from 'zod';
import { createTaskSchema } from '../../features/tasks/tasks.schemas.js';
import { MAX_DRAFT_TASKS } from './task-drafts.plan.js';

/** API contracts for turning the organizer's own list into tasks. */

/** "Help me taken maken": the organizer's own list, in any form. */
export const draftTasksSchema = z
  .object({ text: z.string().trim().min(1).max(4000) })
  .meta({ id: 'DraftTasks' });
export type DraftTasksInput = z.infer<typeof draftTasksSchema>;

/** The tasks Mila understood, for the organizer to check before anything is created. */
export const taskDraftSchema = z
  .object({
    /** The drafting run: creating the tasks refers to it, and the log keeps it as their source. */
    runId: z.uuid(),
    tasks: z.array(
      z
        .object({
          title: z.string(),
          description: z.string().nullable(),
          priority: z.enum(['low', 'medium', 'high']),
          dueDate: z.iso.date().nullable(),
          assigneeUserId: z.string().nullable(),
          assigneeName: z.string().nullable(),
          /** The existing task with the same title: shown as a warning, unticked by default. */
          duplicateOf: z.string().nullable(),
        })
        .meta({ id: 'DraftTask' }),
    ),
  })
  .meta({ id: 'TaskDraft' });
export type TaskDraftDto = z.infer<typeof taskDraftSchema>;

export const createDraftTasksSchema = z
  .object({ tasks: z.array(createTaskSchema).min(1).max(MAX_DRAFT_TASKS) })
  .meta({ id: 'CreateDraftTasks' });
export type CreateDraftTasksInput = z.infer<typeof createDraftTasksSchema>;
