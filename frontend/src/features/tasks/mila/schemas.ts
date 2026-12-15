import { z } from 'zod';
import type { AcceptTaskSuggestions, AiSuggestion, Label } from '@/api/generated/types.gen';
import { zAcceptEventUpdate, zAnswerQuestion, zDraftTasks } from '@/api/generated/zod.gen';
import { msg } from '@/i18n/keys';
import { EMPTY_TASK, type TaskFormValues } from '../schemas';

export type TaskSuggestion = Extract<AiSuggestion, { kind: 'task_suggestion' }>;
export type QuestionSuggestion = Extract<AiSuggestion, { kind: 'question' }>;
export type EventUpdateSuggestion = Extract<AiSuggestion, { kind: 'update_event' }>;

/** The longest answer, event field value and list the API takes. */
export const ANSWER_MAX = zAnswerQuestion.shape.text.maxLength!;
const VALUE_MAX = zAcceptEventUpdate.shape.value.unwrap().maxLength!;
export const DRAFT_TEXT_MAX = zDraftTasks.shape.text.maxLength!;

export const answerSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, msg('mila.tasks.validation.answerRequired'))
    .max(ANSWER_MAX, msg('mila.tasks.validation.answerTooLong')),
});

export const eventUpdateSchema = z.object({
  value: z.string().trim().min(1, msg('mila.tasks.validation.valueRequired')).max(VALUE_MAX),
});

/** Her labels that the event still has: one deleted since would make adding the task fail. */
const labelsStillThere = (suggestion: TaskSuggestion, labels: Pick<Label, 'id'>[]) => {
  const existing = new Set(labels.map((label) => label.id));
  return (suggestion.payload.labelIds ?? []).filter((id) => existing.has(id));
};

/** Accepting a task without editing it: the suggestion is the task. */
export const asIsItem = (
  suggestion: TaskSuggestion,
  labels: Pick<Label, 'id'>[],
): AcceptTaskSuggestions['items'][number] => ({
  suggestionId: suggestion.id,
  task: { ...suggestion.payload, labelIds: labelsStillThere(suggestion, labels) },
});

/** The task dialog, filled in with the suggestion. */
export const suggestionToTaskForm = (
  suggestion: TaskSuggestion,
  labels: Pick<Label, 'id'>[],
): TaskFormValues => ({
  ...EMPTY_TASK,
  title: suggestion.payload.title,
  description: suggestion.payload.description ?? '',
  priority: suggestion.payload.priority,
  dueDate: suggestion.payload.dueDate ?? '',
  labelIds: labelsStillThere(suggestion, labels),
});

/** "Help me taken maken": the organizer's list. */
export const draftTextSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, msg('mila.tasks.validation.listRequired'))
    .max(DRAFT_TEXT_MAX, msg('mila.tasks.validation.listTooLong')),
});
