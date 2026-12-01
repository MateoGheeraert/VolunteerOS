import { z } from 'zod';
import { createPlanningRuleSchema } from '../../features/planning/planning-rule.schemas.js';
import { MAX_OPEN_NOTE_RULES } from '../rule-drafts/rule-drafts.plan.js';
import { MAX_PLACEMENTS } from './allocation.plan.js';

/** API contracts for "Laat Mila verdelen" (docs/info.md §7.7.1 C). */

const placementRef = z.object({ applicationId: z.uuid(), shiftId: z.uuid() });

/** Taking over (or dropping) some of a proposal's placements: all, a shift's, a person's. */
export const placementsSchema = z
  .object({ suggestionId: z.uuid(), placements: z.array(placementRef).min(1).max(MAX_PLACEMENTS) })
  .meta({ id: 'AllocationPlacements' });
export type PlacementsInput = z.infer<typeof placementsSchema>;

export const acceptPlacementsResultSchema = z
  .object({
    placed: z.number().int(),
    /** No longer possible (the board changed): left out. */
    skipped: z.number().int(),
  })
  .meta({ id: 'AcceptPlacementsResult' });
export type AcceptPlacementsResultDto = z.infer<typeof acceptPlacementsResultSchema>;

/** Accepting rules read from notes: each as the organizer set it (person picked, scope). */
export const acceptNoteRulesSchema = z
  .object({
    items: z
      .array(z.object({ suggestionId: z.uuid(), rule: createPlanningRuleSchema }))
      .min(1)
      .max(MAX_OPEN_NOTE_RULES),
  })
  .meta({ id: 'AcceptNoteRules' });
export type AcceptNoteRulesInput = z.infer<typeof acceptNoteRulesSchema>;
