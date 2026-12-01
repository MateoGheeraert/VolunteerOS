import { z } from 'zod';
import { createPlanningRuleSchema } from '../../features/planning/planning-rule.schemas.js';
import { ruleDraftSchema } from '../ai.types.js';
import { MAX_DRAFT_RULES } from './rule-drafts.plan.js';

/** API contracts for reading planning rules from the organizer's words (docs/info.md §7.7.1 B). */

/** "Vertel Mila iets over de planning". */
export const draftRulesSchema = z
  .object({ text: z.string().trim().min(1).max(2000) })
  .meta({ id: 'DraftRules' });
export type DraftRulesInput = z.infer<typeof draftRulesSchema>;

export const ruleDraftResultSchema = z
  .object({
    /** The drafting run: saving the rules refers to it, the log keeps it as their source. */
    runId: z.uuid(),
    rules: z.array(ruleDraftSchema),
    /** Names Mila couldn't match to anyone on the event. */
    unknownNames: z.array(z.string()),
  })
  .meta({ id: 'RuleDraftResult' });
export type RuleDraftResultDto = z.infer<typeof ruleDraftResultSchema>;

export const createRulesFromDraftSchema = z
  .object({ rules: z.array(createPlanningRuleSchema).min(1).max(MAX_DRAFT_RULES) })
  .meta({ id: 'CreateRulesFromDraft' });
export type CreateRulesFromDraftInput = z.infer<typeof createRulesFromDraftSchema>;
