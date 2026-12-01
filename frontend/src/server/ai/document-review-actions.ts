'use server';

import { z } from 'zod';
import { documentReviewControllerStart } from '@/api/generated';
import { zStartDocumentReview } from '@/api/generated/zod.gen';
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
