'use server';

import { z } from 'zod';
import {
  documentReviewControllerFinish,
  documentReviewControllerReadAgain,
  documentReviewControllerStart,
} from '@/api/generated';
import { zFinishDocumentReview, zStartDocumentReview } from '@/api/generated/zod.gen';
import { msg } from '@/i18n/keys';
import { actionClient } from '../action-client';
import { asksMila } from './ask-mila';
import { revalidateEvent } from './revalidate';

const id = z.uuid();

/** Gives Mila the documents of a new event, once they are uploaded. Bind the event. */
export const startDocumentReview = actionClient
  .metadata({ name: 'startDocumentReview', ...asksMila })
  .bindArgsSchemas([id])
  .inputSchema(zStartDocumentReview)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await documentReviewControllerStart({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Mila reads the documents again: after a failure, or when the event moved. Bind the event. */
export const readDocumentsAgain = actionClient
  .metadata({
    name: 'readDocumentsAgain',
    conflictMessages: [
      ...asksMila.conflictMessages,
      { prefix: 'finished: ', message: msg('documentReview.alreadyFinished') },
    ],
  })
  .bindArgsSchemas([id])
  .action(async ({ bindArgsParsedInputs: [eventId] }) => {
    await documentReviewControllerReadAgain({ path: { eventId } });
    revalidateEvent(eventId);
  });

/** Adds what the organizer kept and rejects the rest. Bind the event. */
export const finishDocumentReview = actionClient
  .metadata({
    name: 'finishDocumentReview',
    conflictMessages: [
      { prefix: 'finished: ', message: msg('documentReview.alreadyFinished') },
      { prefix: 'changed: ', message: msg('documentReview.changed') },
      { prefix: 'dates_changed: ', message: msg('documentReview.datesChanged') },
    ],
  })
  .bindArgsSchemas([id])
  .inputSchema(zFinishDocumentReview)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    const { data } = await documentReviewControllerFinish({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
    return data;
  });
