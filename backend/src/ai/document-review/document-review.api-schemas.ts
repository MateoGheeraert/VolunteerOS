import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';
import { documentReview, sourceSubjectEnum } from '../../db/schema/index.js';

/** API contracts for the document review (docs/info.md §7.12). */

/** How many files Mila reads for one event. */
export const MAX_SOURCE_DOCUMENTS = 3;
export const MAX_CONTEXT_CHARACTERS = 2_000;

/** Giving Mila the documents of a new event: files already among the event's own files. */
export const startDocumentReviewSchema = createInsertSchema(documentReview, {
  context: (schema) => schema.trim().max(MAX_CONTEXT_CHARACTERS),
})
  .pick({ context: true })
  .extend({
    sources: z
      .array(z.object({ uploadId: z.uuid(), subject: z.enum(sourceSubjectEnum.enumValues) }))
      .min(1)
      .max(MAX_SOURCE_DOCUMENTS)
      .refine(
        (sources) => new Set(sources.map(({ uploadId }) => uploadId)).size === sources.length,
        { message: 'sources: the same file twice' },
      ),
  })
  .meta({ id: 'StartDocumentReview' });
export type StartDocumentReviewInput = z.infer<typeof startDocumentReviewSchema>;

/** Whether an organizer can give Mila documents at all: AI and file storage are on. */
export const documentReviewAvailabilitySchema = z
  .object({ available: z.boolean() })
  .meta({ id: 'DocumentReviewAvailability' });
