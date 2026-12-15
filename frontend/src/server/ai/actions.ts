'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  budgetReviewControllerAccept,
  aiEventControllerAcceptEventUpdate,
  taskSuggestionsControllerAccept,
  aiEventControllerAnswer,
  taskDraftsControllerCreate,
  taskDraftsControllerDraft,
  aiEventControllerMarkSeen,
  aiEventControllerReject,
  budgetReviewControllerRequest,
  taskSuggestionsControllerRequest,
  aiOrganizationControllerRemoveMemory,
  milaChatControllerDelete,
  milaChangesControllerAccept,
} from '@/api/generated';
import {
  zAcceptBudgetLines,
  zAcceptTaskSuggestions,
  zCreateDraftTasks,
  zMarkAiSuggestionsSeen,
} from '@/api/generated/zod.gen';
import { askMilaSchema, instructionBody } from '@/features/ai/schemas';
import {
  budgetApiFields,
  budgetEntryFormSchema,
  toBudgetEntryBody,
} from '@/features/budget/schemas';
import { answerSchema, draftTextSchema, eventUpdateSchema } from '@/features/tasks/mila/schemas';
import { taskApiFields, taskFormSchema, toTaskBody } from '@/features/tasks/schemas';
import { msg } from '@/i18n/keys';
import { actionClient } from '../action-client';
import { asksMila } from './ask-mila';
import { revalidateEvent } from './revalidate';

const id = z.uuid();

/** Accepted budget lines also show on their supplier's pages. */
function revalidateBudget(eventId: string) {
  revalidatePath(`/events/${eventId}`, 'layout');
  revalidatePath('/suppliers', 'layout');
}

const handled = msg('mila.common.alreadyHandled');

/** Bind the event. */
export const requestTaskSuggestions = actionClient
  .metadata({ name: 'requestTaskSuggestions', ...asksMila })
  .bindArgsSchemas([id])
  .action(async ({ bindArgsParsedInputs: [eventId] }) => {
    await taskSuggestionsControllerRequest({ path: { eventId }, body: {} });
    revalidateEvent(eventId);
  });

/** "Mila, bekijk mijn begroting". Bind the event. */
export const requestBudgetReview = actionClient
  .metadata({ name: 'requestBudgetReview', ...asksMila })
  .bindArgsSchemas([id])
  .inputSchema(askMilaSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await budgetReviewControllerRequest({
      path: { eventId },
      body: instructionBody(parsedInput),
    });
    revalidateEvent(eventId);
  });

/** One budget line, as edited in the budget line form. Bind the event and the suggestion. */
export const acceptBudgetLine = actionClient
  .metadata({ name: 'acceptBudgetLine', apiFields: budgetApiFields, conflictMessage: handled })
  .bindArgsSchemas([id, id])
  .inputSchema(budgetEntryFormSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, suggestionId] }) => {
    await budgetReviewControllerAccept({
      path: { eventId },
      body: { items: [{ suggestionId, entry: toBudgetEntryBody(parsedInput) }] },
    });
    revalidateBudget(eventId);
    return { id: suggestionId };
  });

/** Several budget lines at once, as proposed. Bind the event. */
export const acceptBudgetLinesAsIs = actionClient
  .metadata({ name: 'acceptBudgetLinesAsIs', conflictMessage: handled })
  .bindArgsSchemas([id])
  .inputSchema(zAcceptBudgetLines)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await budgetReviewControllerAccept({
      path: { eventId },
      body: parsedInput,
    });
    revalidateBudget(eventId);
  });

/** One task suggestion, as edited in the task dialog. Bind the event and the suggestion. */
export const acceptTaskSuggestion = actionClient
  .metadata({ name: 'acceptTaskSuggestion', apiFields: taskApiFields, conflictMessage: handled })
  .bindArgsSchemas([id, id])
  .inputSchema(taskFormSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, suggestionId] }) => {
    await taskSuggestionsControllerAccept({
      path: { eventId },
      body: { items: [{ suggestionId, task: toTaskBody(parsedInput) }] },
    });
    revalidateEvent(eventId);
  });

/** Several task suggestions at once, as suggested. Bind the event. */
export const acceptTaskSuggestionsAsIs = actionClient
  .metadata({ name: 'acceptTaskSuggestionsAsIs', conflictMessage: handled })
  .bindArgsSchemas([id])
  .inputSchema(zAcceptTaskSuggestions)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await taskSuggestionsControllerAccept({
      path: { eventId },
      body: parsedInput,
    });
    revalidateEvent(eventId);
  });

/** Bind the event and the suggestion. */
export const acceptEventUpdate = actionClient
  .metadata({ name: 'acceptEventUpdate', conflictMessage: handled })
  .bindArgsSchemas([id, id])
  .inputSchema(eventUpdateSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, suggestionId] }) => {
    await aiEventControllerAcceptEventUpdate({
      path: { eventId, suggestionId },
      body: { value: parsedInput.value },
    });
    revalidateEvent(eventId);
  });

/** Bind the event and the question. */
export const answerQuestion = actionClient
  .metadata({ name: 'answerQuestion', ...asksMila, conflictMessage: handled })
  .bindArgsSchemas([id, id])
  .inputSchema(answerSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, suggestionId] }) => {
    await aiEventControllerAnswer({ path: { eventId, suggestionId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** "Niet nodig" on a suggestion, "Overslaan" on a question. Bind the event and the suggestion. */
export const rejectSuggestion = actionClient
  .metadata({ name: 'rejectSuggestion', conflictMessage: handled })
  .bindArgsSchemas([id, id])
  .action(async ({ bindArgsParsedInputs: [eventId, suggestionId] }) => {
    await aiEventControllerReject({ path: { eventId, suggestionId } });
    revalidateEvent(eventId);
  });

/** The cards were on screen: for the pilot metric "shown". Bind the event. */
export const markSuggestionsSeen = actionClient
  .metadata({ name: 'markSuggestionsSeen' })
  .bindArgsSchemas([id])
  .inputSchema(zMarkAiSuggestionsSeen)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await aiEventControllerMarkSeen({ path: { eventId }, body: parsedInput });
  });

/** Bind the memory. */
export const deleteAiMemory = actionClient
  .metadata({ name: 'deleteAiMemory' })
  .bindArgsSchemas([id])
  .action(async ({ bindArgsParsedInputs: [memoryId] }) => {
    await aiOrganizationControllerRemoveMemory({ path: { memoryId } });
    revalidatePath('/settings/ai');
  });

/** Mila turns the organizer's list into tasks to check. Bind the event. */
export const draftTasks = actionClient
  .metadata({ name: 'draftTasks', ...asksMila })
  .bindArgsSchemas([id])
  .inputSchema(draftTextSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    const { data } = await taskDraftsControllerDraft({ path: { eventId }, body: parsedInput });
    return data;
  });

/** Creates the drafted tasks the organizer kept. Bind the event and the drafting run. */
export const createDraftTasks = actionClient
  .metadata({ name: 'createDraftTasks' })
  .bindArgsSchemas([id, id])
  .inputSchema(zCreateDraftTasks)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, runId] }) => {
    await taskDraftsControllerCreate({ path: { eventId, runId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Hides one of the organizer's conversations with Mila (a soft delete). Bind the event. */
export const deleteMilaConversation = actionClient
  .metadata({ name: 'deleteMilaConversation' })
  .bindArgsSchemas([id, id])
  .action(async ({ bindArgsParsedInputs: [eventId, conversationId] }) => {
    await milaChatControllerDelete({ path: { eventId, conversationId } });
    revalidatePath(`/events/${eventId}/mila`);
  });

/**
 * Bind the event and the change Mila proposed in the chat. `outdated`: the item had changed in
 * the meantime, so nothing was written and the proposal is closed (docs/info.md §7.13).
 */
export const acceptChange = actionClient
  .metadata({
    name: 'acceptChange',
    conflictMessage: handled,
    // A new name already taken: the proposal stays open, so say that and not "already handled".
    conflictMessages: [
      { prefix: 'name: a label', message: msg('labels.nameTaken') },
      { prefix: 'name: a team', message: msg('planning.teams.nameTaken') },
      {
        prefix: 'name: an archived supplier',
        message: msg('suppliers.validation.nameTakenArchived'),
      },
      { prefix: 'name: a supplier', message: msg('suppliers.validation.nameTaken') },
    ],
  })
  .bindArgsSchemas([id, id])
  .action(async ({ bindArgsParsedInputs: [eventId, suggestionId] }) => {
    const { data } = await milaChangesControllerAccept({ path: { eventId, suggestionId } });
    revalidateEvent(eventId);
    // A supplier change shows on the supplier pages too.
    revalidatePath('/suppliers', 'layout');
    return data;
  });
