import { z } from 'zod';
import { createTaskSchema } from '../../features/tasks/tasks.schemas.js';
import { MAX_PROMO_ACTIONS } from './promotion-plan.plan.js';

/** API contracts for Mila's promotion plan (docs/info.md §7.11). */

/**
 * Accepting promo actions: each as a task (as edited in the dialog, or as suggested), with an
 * estimated expense for its cost when `addBudgetLine` is set.
 */
export const acceptPromoActionsSchema = z
  .object({
    items: z
      .array(
        z.object({
          suggestionId: z.uuid(),
          task: createTaskSchema,
          addBudgetLine: z.boolean(),
        }),
      )
      .min(1)
      .max(MAX_PROMO_ACTIONS),
  })
  .meta({ id: 'AcceptPromoActions' });
export type AcceptPromoActionsInput = z.infer<typeof acceptPromoActionsSchema>;
