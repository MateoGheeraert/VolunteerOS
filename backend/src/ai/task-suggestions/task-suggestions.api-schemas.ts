import { z } from 'zod';
import { createTaskSchema } from '../../features/tasks/tasks.schemas.js';
import { MAX_OPEN_TASKS } from './task-suggestions.plan.js';

/** API contracts for Mila's task suggestions. */

/** Accepting a task suggestion: the task as the organizer edited it in the dialog. */
export const acceptTaskSuggestionsSchema = z
  .object({
    items: z
      .array(z.object({ suggestionId: z.uuid(), task: createTaskSchema }))
      .min(1)
      .max(MAX_OPEN_TASKS),
  })
  .meta({ id: 'AcceptTaskSuggestions' });
export type AcceptTaskSuggestionsInput = z.infer<typeof acceptTaskSuggestionsSchema>;
