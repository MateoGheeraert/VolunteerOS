import { z } from 'zod';
import { createBudgetEntrySchema } from '../../features/budget/budget.schemas.js';
import { MAX_BUDGET_LINES } from './budget-review.plan.js';

/** API contracts for Mila's budget review. */

/** Accepting budget lines Mila proposed: each as the organizer edited it, or as proposed. */
export const acceptBudgetLinesSchema = z
  .object({
    items: z
      .array(z.object({ suggestionId: z.uuid(), entry: createBudgetEntrySchema }))
      .min(1)
      .max(MAX_BUDGET_LINES),
  })
  .meta({ id: 'AcceptBudgetLines' });
export type AcceptBudgetLinesInput = z.infer<typeof acceptBudgetLinesSchema>;
