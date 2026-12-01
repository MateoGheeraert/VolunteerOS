'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  promotionControllerCreateTask,
  promotionControllerUpdateAudience,
  promotionPlanControllerAccept,
  promotionPlanControllerRequest,
} from '@/api/generated';
import { zAcceptPromoActions } from '@/api/generated/zod.gen';
import { askMilaSchema, instructionBody } from '@/features/ai/schemas';
import {
  audienceApiFields,
  audienceFormSchema,
  toAudienceBody,
} from '@/features/promotion/schemas';
import { taskApiFields, taskFormSchema, toTaskBody } from '@/features/tasks/schemas';
import { msg } from '@/i18n/keys';
import { actionClient } from '../action-client';
import { asksMila } from '../ai/ask-mila';
import { revalidateEvent } from '../ai/revalidate';

const id = z.uuid();

/** Saves the whole Publiek. Bind the event. */
export const updateAudience = actionClient
  .metadata({ name: 'updateAudience', apiFields: audienceApiFields })
  .bindArgsSchemas([id])
  .inputSchema(audienceFormSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await promotionControllerUpdateAudience({
      path: { eventId },
      body: toAudienceBody(parsedInput),
    });
    revalidatePath(`/events/${eventId}`, 'layout');
  });

/** The organizer's own promotion action: a task labelled Promotie. Bind the event. */
export const createPromotionTask = actionClient
  .metadata({ name: 'createPromotionTask', apiFields: taskApiFields })
  .bindArgsSchemas([id])
  .inputSchema(taskFormSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await promotionControllerCreateTask({ path: { eventId }, body: toTaskBody(parsedInput) });
    revalidateEvent(eventId);
  });

/** "Maak promotieplan", optionally steered. Bind the event. */
export const requestPromotionPlan = actionClient
  .metadata({ name: 'requestPromotionPlan', ...asksMila })
  .bindArgsSchemas([id])
  .inputSchema(askMilaSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await promotionPlanControllerRequest({
      path: { eventId },
      body: instructionBody(parsedInput),
    });
    revalidateEvent(eventId);
  });

/**
 * One promo action, as edited in the task dialog. Bind the event, the suggestion and whether to
 * add a budget line too.
 */
export const acceptPromoAction = actionClient
  .metadata({
    name: 'acceptPromoAction',
    apiFields: taskApiFields,
    conflictMessage: msg('mila.common.alreadyHandled'),
  })
  .bindArgsSchemas([id, id, z.boolean()])
  .inputSchema(taskFormSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, suggestionId, addBudgetLine] }) => {
    await promotionPlanControllerAccept({
      path: { eventId },
      body: { items: [{ suggestionId, task: toTaskBody(parsedInput), addBudgetLine }] },
    });
    revalidateEvent(eventId);
  });

/** Several promo actions at once, as suggested. Bind the event. */
export const acceptPromoActionsAsIs = actionClient
  .metadata({ name: 'acceptPromoActionsAsIs', conflictMessage: msg('mila.common.alreadyHandled') })
  .bindArgsSchemas([id])
  .inputSchema(zAcceptPromoActions)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await promotionPlanControllerAccept({
      path: { eventId },
      body: parsedInput,
    });
    revalidateEvent(eventId);
  });
