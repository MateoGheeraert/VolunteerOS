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

/** Mila's read tools by name: what the chat says she is reading while she uses one. */
export const CHAT_TOOLS = [
  'list_editions',
  'get_event',
  'get_tasks',
  'get_planning',
  'get_budget',
  'get_suppliers',
  'get_promotion',
  'get_files',
  'get_activity',
] as const;
export const chatToolSchema = z.enum(CHAT_TOOLS);
export type ChatTool = z.infer<typeof chatToolSchema>;
export const isChatTool = (name: string): name is ChatTool =>
  (CHAT_TOOLS as readonly string[]).includes(name);
