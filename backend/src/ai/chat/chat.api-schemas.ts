import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { dateTimeOutput } from '../../common/schemas.js';
import {
  milaConversation,
  milaMessage,
  milaTurnFailureEnum,
  type MilaConversationRow,
  type MilaMessageRow,
} from '../../db/schema/index.js';
import { CHAT_LIMITS } from './chat-rules.js';
import { chatSourceSchema } from './chat.types.js';

/** API contracts of Mila's chat (docs/info.md §7.13), derived from its tables. */

export const milaMessageSchema = createSelectSchema(milaMessage, {
  sources: z.array(chatSourceSchema.meta({ id: 'MilaChatSource' })),
  // An explicit union: the client generator drops a nullable enum's null.
  failureReason: z.union([z.enum(milaTurnFailureEnum.enumValues), z.null()]),
  createdAt: dateTimeOutput,
})
  .omit({ conversationId: true, organizationId: true, model: true })
  .meta({ id: 'MilaMessage' });
export type MilaMessageDto = z.infer<typeof milaMessageSchema>;

export const milaConversationSchema = createSelectSchema(milaConversation, {
  createdAt: dateTimeOutput,
  updatedAt: dateTimeOutput,
})
  .pick({ id: true, title: true, createdAt: true, updatedAt: true })
  .meta({ id: 'MilaConversation' });
export type MilaConversationDto = z.infer<typeof milaConversationSchema>;

export const milaConversationDetailSchema = milaConversationSchema
  .extend({ messages: z.array(milaMessageSchema) })
  .meta({ id: 'MilaConversationDetail' });
export type MilaConversationDetailDto = z.infer<typeof milaConversationDetailSchema>;

/** A question; without a conversation it starts a new one. */
export const askMilaChatSchema = z
  .object({
    conversationId: z.uuid().optional(),
    question: z.string().trim().min(1).max(CHAT_LIMITS.questionLength),
  })
  .meta({ id: 'AskMilaChat' });
export type AskMilaChatInput = z.infer<typeof askMilaChatSchema>;

/**
 * One line of the answer stream (`application/x-ndjson`): first `start` with both messages, then
 * `tool` (she reads something) and `text` (a piece of her answer) as they come, and last `done`
 * or `failed` with her saved answer, markers resolved to sources.
 */
export const milaChatEventSchema = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('start'),
      conversation: milaConversationSchema,
      question: milaMessageSchema,
      answer: milaMessageSchema,
    }),
    z.object({ type: z.literal('tool'), name: z.string() }),
    z.object({ type: z.literal('text'), delta: z.string() }),
    z.object({ type: z.literal('done'), answer: milaMessageSchema }),
    z.object({ type: z.literal('failed'), answer: milaMessageSchema }),
  ])
  .meta({ id: 'MilaChatEvent' });
export type MilaChatEvent = z.infer<typeof milaChatEventSchema>;

export const toMilaMessageDto = (row: MilaMessageRow): MilaMessageDto => ({
  id: row.id,
  role: row.role,
  content: row.content,
  sources: row.sources,
  status: row.status,
  failureReason: row.failureReason,
  createdAt: row.createdAt.toISOString(),
});

export const toMilaConversationDto = (row: MilaConversationRow): MilaConversationDto => ({
  id: row.id,
  title: row.title,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
