import { z } from 'zod';
import { createTeamSchema } from '../../features/planning/planning.schemas.js';
import { MAX_CARDS_PER_RUN } from './shift-suggestions.plan.js';

/** API contracts for Mila's teams and shifts (docs/info.md §7.7.1 A). */

/** Accepting team cards: each team (as edited) with the shifts the organizer kept. */
export const acceptTeamSuggestionsSchema = z
  .object({
    items: z
      .array(
        z.object({
          suggestionId: z.uuid(),
          team: createTeamSchema,
          shifts: z
            .array(
              z.object({
                startsAt: z.iso.datetime({ offset: true }),
                endsAt: z.iso.datetime({ offset: true }),
                capacity: z.number().int().min(1).max(500),
              }),
            )
            .max(20),
        }),
      )
      .min(1)
      .max(MAX_CARDS_PER_RUN),
  })
  .meta({ id: 'AcceptTeamSuggestions' });
export type AcceptTeamSuggestionsInput = z.infer<typeof acceptTeamSuggestionsSchema>;

/** Accepting shift changes, each optionally with another capacity. */
export const acceptShiftChangesSchema = z
  .object({
    items: z
      .array(
        z.object({
          suggestionId: z.uuid(),
          capacity: z.number().int().min(1).max(500).optional(),
        }),
      )
      .min(1)
      .max(MAX_CARDS_PER_RUN),
  })
  .meta({ id: 'AcceptShiftChanges' });
export type AcceptShiftChangesInput = z.infer<typeof acceptShiftChangesSchema>;
