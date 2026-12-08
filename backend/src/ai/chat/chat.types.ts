import { z } from 'zod';

/**
 * A record Mila's answer is based on, shown as a chip that links to it. `ref` is the marker she
 * wrote (`T3`); `eventId` is the edition the record belongs to, so a chip can link to an earlier
 * edition. Ids never reach the model: tools hand it refs, and the server maps them back.
 */
export const chatSourceSchema = z.object({
  ref: z.string(),
  type: z.enum([
    'event',
    'task',
    'team',
    'shift',
    'budget_entry',
    'supplier',
    'upload',
    'activity',
  ]),
  id: z.string(),
  eventId: z.string(),
  label: z.string(),
});
export type ChatSource = z.infer<typeof chatSourceSchema>;
export type ChatSourceType = ChatSource['type'];
