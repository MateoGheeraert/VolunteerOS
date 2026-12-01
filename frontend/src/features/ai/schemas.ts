import { z } from 'zod';
import type { AskMila } from '@/api/generated/types.gen';
import { zAskMila } from '@/api/generated/zod.gen';

/** What the organizer tells Mila with a request on any page ("geen drukwerk"); empty: nothing. */
export const askMilaSchema = z.object({
  instruction: z.string().trim().pipe(zAskMila.shape.instruction.unwrap()),
});

/** The request body: no instruction rather than an empty one. */
export const instructionBody = ({ instruction }: z.infer<typeof askMilaSchema>): AskMila => ({
  instruction: instruction || undefined,
});
