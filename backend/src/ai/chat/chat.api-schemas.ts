import type { InferUIMessageChunk, UIMessage } from 'ai';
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
import { aiRunSchema, aiSuggestionSchema } from '../ai.api-schemas.js';
import { toRunDto } from '../runs/ai-runs.service.js';
import { toSuggestionDto } from '../suggestions/ai-suggestions.service.js';
import { CHAT_LIMITS } from './chat-rules.js';
import { chatSourceSchema, chatToolSchema } from './chat.types.js';
import type { ProposalBlockRow } from './mila-chat.repository.js';

/** API contracts of Mila's chat (docs/info.md §7.13), derived from its tables. */

/**
 * A run her answer started, with what it proposes (docs/info.md §7.13 "Acting: proposals"):
 * empty while it is busy, every proposal it made after, whatever became of it.
 */
export const milaProposalBlockSchema = z
  .object({ run: aiRunSchema, proposals: z.array(aiSuggestionSchema) })
  .meta({ id: 'MilaProposalBlock' });
export type MilaProposalBlockDto = z.infer<typeof milaProposalBlockSchema>;

export const milaMessageSchema = createSelectSchema(milaMessage, {
  sources: z.array(chatSourceSchema.meta({ id: 'MilaChatSource' })),
  // An explicit union: the client generator drops a nullable enum's null.
  failureReason: z.union([z.enum(milaTurnFailureEnum.enumValues), z.null()]),
  createdAt: dateTimeOutput,
})
  .omit({ conversationId: true, organizationId: true, model: true })
  .extend({ proposals: z.array(milaProposalBlockSchema) })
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
 * The data parts of Mila's answer stream, an AI SDK UI message stream (Server-Sent Events):
 * `conversation` (transient, first: the conversation the question went to), `reading` (transient:
 * the tool she is using) and `answer` (last: her saved answer, markers resolved to sources). Her
 * text streams as ordinary text parts in between.
 */
export const milaChatDataSchema = z
  .object({
    conversation: milaConversationSchema,
    reading: z.object({ tool: chatToolSchema.meta({ id: 'MilaChatTool' }) }),
    answer: milaMessageSchema,
  })
  .meta({ id: 'MilaChatData' });
export type MilaChatData = z.infer<typeof milaChatDataSchema>;

/** Her answer as the AI SDK's UI message, with the data parts above. */
export type MilaUIMessage = UIMessage<never, MilaChatData>;

/** Where her answer is streamed to. */
export interface MilaChatWriter {
  write(chunk: InferUIMessageChunk<MilaUIMessage>): void;
}

export const toMilaProposalBlockDto = (block: ProposalBlockRow): MilaProposalBlockDto => ({
  run: toRunDto(block.run),
  proposals: block.proposals.map(toSuggestionDto),
});

/** `blocks`: the proposal blocks of every message; this one's are picked out. */
export const toMilaMessageDto = (
  row: MilaMessageRow,
  blocks: readonly ProposalBlockRow[] = [],
): MilaMessageDto => ({
  id: row.id,
  role: row.role,
  content: row.content,
  sources: row.sources,
  status: row.status,
  failureReason: row.failureReason,
  createdAt: row.createdAt.toISOString(),
  proposals: blocks.filter((block) => block.messageId === row.id).map(toMilaProposalBlockDto),
});

export const toMilaConversationDto = (row: MilaConversationRow): MilaConversationDto => ({
  id: row.id,
  title: row.title,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
