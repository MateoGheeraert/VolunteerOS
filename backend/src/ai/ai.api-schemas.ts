import { z } from 'zod';
import { dateTimeOutput } from '../common/schemas.js';
import { aiFeatureEnum, aiRunFailureReasonEnum } from '../db/schema/index.js';
import {
  budgetInsightPayloadSchema,
  budgetLinePayloadSchema,
  citationSchema,
  promoActionPayloadSchema,
  questionAnswerSchema,
  questionPayloadSchema,
  taskSuggestionPayloadSchema,
  updateEventPayloadSchema,
  allocationPayloadSchema,
  itemChangePayloadSchema,
  planningRulePayloadSchema,
  shiftChangePayloadSchema,
  teamSuggestionPayloadSchema,
  droppedItemSchema,
} from './ai.types.js';

/** API contracts every AI feature shares: asking, runs, suggestions, memory and usage. */

/** Asking Mila for something, with what she should take into account (empty: she decides). */
export const askMilaSchema = z
  .object({ instruction: z.string().trim().max(500).optional() })
  .meta({ id: 'AskMila' });
export type AskMilaInput = z.infer<typeof askMilaSchema>;

const suggestionBase = {
  id: z.uuid(),
  eventId: z.uuid(),
  status: z.enum(['pending', 'accepted', 'rejected', 'dismissed_stale']),
  title: z.string(),
  explanation: z.string(),
  citations: z.array(citationSchema.meta({ id: 'AiCitation' })),
  createdAt: dateTimeOutput,
  seenAt: dateTimeOutput.nullable(),
};

export const aiSuggestionSchema = z
  .discriminatedUnion('kind', [
    z.object({
      ...suggestionBase,
      kind: z.literal('task_suggestion'),
      payload: taskSuggestionPayloadSchema.meta({ id: 'AiTaskSuggestionPayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('question'),
      payload: questionPayloadSchema.meta({ id: 'AiQuestionPayload' }),
      answer: questionAnswerSchema.nullable(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('update_event'),
      payload: updateEventPayloadSchema.meta({ id: 'AiUpdateEventPayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('budget_line'),
      payload: budgetLinePayloadSchema.meta({ id: 'AiBudgetLinePayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('promo_action'),
      payload: promoActionPayloadSchema.meta({ id: 'AiPromoActionPayload' }),
      answer: z.null(),
    }),
    // The planning page (docs/info.md §7.7.1).
    z.object({
      ...suggestionBase,
      kind: z.literal('team_suggestion'),
      payload: teamSuggestionPayloadSchema.meta({ id: 'AiTeamSuggestionPayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('budget_insight'),
      payload: budgetInsightPayloadSchema.meta({ id: 'AiBudgetInsightPayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('shift_change'),
      payload: shiftChangePayloadSchema.meta({ id: 'AiShiftChangePayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('planning_rule'),
      payload: planningRulePayloadSchema.meta({ id: 'AiPlanningRulePayload' }),
      answer: z.null(),
    }),
    z.object({
      ...suggestionBase,
      kind: z.literal('allocation'),
      payload: allocationPayloadSchema.meta({ id: 'AiAllocationPayload' }),
      answer: z.null(),
    }),
    // Mila's changes from the chat (docs/info.md §7.13 "Changing items").
    z.object({
      ...suggestionBase,
      kind: z.literal('item_change'),
      payload: itemChangePayloadSchema.meta({ id: 'AiItemChangePayload' }),
      answer: z.null(),
    }),
  ])
  .meta({ id: 'AiSuggestion' });
export type AiSuggestionDto = z.infer<typeof aiSuggestionSchema>;

export const aiRunSchema = z
  .object({
    id: z.uuid(),
    feature: z.enum(aiFeatureEnum.enumValues),
    trigger: z.enum(['on_demand', 'event_created', 'question_answered']),
    status: z.enum(['queued', 'running', 'succeeded', 'failed']),
    /**
     * Set exactly when the run failed: `cap_reached` (the month's AI budget is used up),
     * `unavailable` (AI is off or no model answered), `failed` (anything else).
     */
    // A union rather than .nullable(): the OpenAPI export drops null from a nullable enum.
    failureReason: z.union([z.enum(aiRunFailureReasonEnum.enumValues), z.null()]),
    /** What the run left out of its proposals and why ("Tent huren", `exists`); [] before it ends. */
    dropped: z.array(droppedItemSchema),
    createdAt: dateTimeOutput,
    finishedAt: dateTimeOutput.nullable(),
  })
  .meta({ id: 'AiRun' });
export type AiRunDto = z.infer<typeof aiRunSchema>;

/** The agent's state for one event: whether AI is available, what runs, and what it suggests. */
export const aiEventStateSchema = z
  .object({
    /** False when no model is configured: the panel says AI is unavailable. */
    enabled: z.boolean(),
    /** The latest run per feature. */
    runs: z.array(aiRunSchema),
    /** The pending suggestions. */
    suggestions: z.array(aiSuggestionSchema),
  })
  .meta({ id: 'AiEventState' });
export type AiEventStateDto = z.infer<typeof aiEventStateSchema>;

/** Accepting a proposed event change, optionally with the value edited. */
export const acceptEventUpdateSchema = z
  .object({ value: z.string().trim().min(1).max(2000).optional() })
  .meta({ id: 'AcceptEventUpdate' });
export type AcceptEventUpdateInput = z.infer<typeof acceptEventUpdateSchema>;

export const answerQuestionSchema = z
  .object({ text: z.string().trim().min(1).max(1000) })
  .meta({ id: 'AnswerQuestion' });
export type AnswerQuestionInput = z.infer<typeof answerQuestionSchema>;

/** Room for everything that can be open on one page at once. */
export const markSeenSchema = z
  .object({ suggestionIds: z.array(z.uuid()).min(1).max(500) })
  .meta({ id: 'MarkAiSuggestionsSeen' });
export type MarkSeenInput = z.infer<typeof markSeenSchema>;

export const aiMemorySchema = z
  .object({
    id: z.uuid(),
    /** The event the fact is about; null for organization-wide facts. */
    event: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    content: z.string(),
    source: z.enum(['organizer_answer', 'inference']),
    confidence: z.enum(['low', 'medium', 'high']),
    citations: z.array(citationSchema),
    copiedFromPreviousEdition: z.boolean(),
    createdAt: dateTimeOutput,
  })
  .meta({ id: 'AiMemory' });
export type AiMemoryDto = z.infer<typeof aiMemorySchema>;

export const aiUsageSchema = z
  .object({ monthToDateCents: z.number().int(), capCents: z.number().int() })
  .meta({ id: 'AiUsage' });
