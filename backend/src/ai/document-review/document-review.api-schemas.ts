import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';
import { dateTimeOutput } from '../../common/schemas.js';
import { documentReview, sourceSubjectEnum } from '../../db/schema/index.js';
import { aiRunSchema } from '../ai.api-schemas.js';
import { citationSchema, documentProposalPayloadSchema, NOT_TAKEN_REASONS } from '../ai.types.js';
import { UNREADABLE_REASONS } from '../source-documents/source-document.js';
import { MAX_DOCUMENT_PROPOSALS } from './document-review.plan.js';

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

const citations = z.array(citationSchema.meta({ id: 'AiCitation' }));

/** The review as its page shows it (docs/info.md §7.12). */
export const documentReviewSchema = z
  .object({
    context: z.string().nullable(),
    /** Set once an organizer finished it. */
    finishedAt: dateTimeOutput.nullable(),
    /** The latest reading; null before the first. */
    run: aiRunSchema.nullable(),
    /** The event moved since Mila read: the review can't be finished before she reads again. */
    datesChanged: z.boolean(),
    /** The hours shifts may fall in now, without a build-up or teardown that is only proposed. */
    hours: z.object({ startsAt: dateTimeOutput, endsAt: dateTimeOutput }),
    documents: z.array(
      z
        .object({
          uploadId: z.uuid(),
          name: z.string(),
          subject: z.enum(sourceSubjectEnum.enumValues),
          /** `waiting`: not read yet; `cut`: read up to `readUpTo`. */
          state: z.enum(['waiting', 'read', 'cut', 'unreadable']),
          readUpTo: z.string().nullable(),
          // A union rather than .nullable(): the OpenAPI export drops null from a nullable enum.
          reason: z.union([z.enum(UNREADABLE_REASONS), z.null()]),
        })
        .meta({ id: 'DocumentReviewDocument' }),
    ),
    /** The proposals that wait for a decision. */
    proposals: z.array(
      z
        .object({
          id: z.uuid(),
          title: z.string(),
          payload: documentProposalPayloadSchema.meta({ id: 'DocumentProposalPayload' }),
          citations,
        })
        .meta({ id: 'DocumentProposal' }),
    ),
    notTaken: z.array(
      z
        .object({ title: z.string(), reason: z.enum(NOT_TAKEN_REASONS), citations })
        .meta({ id: 'DocumentNotTaken' }),
    ),
    /** Proposals that fell off at the limit. */
    leftOut: z.number().int(),
  })
  .meta({ id: 'DocumentReview' });
export type DocumentReviewDto = z.infer<typeof documentReviewSchema>;

/** Finishing: the proposals to add, from the reading the organizer saw. */
export const finishDocumentReviewSchema = z
  .object({
    runId: z.uuid(),
    accepted: z.array(z.uuid()).max(MAX_DOCUMENT_PROPOSALS),
  })
  .meta({ id: 'FinishDocumentReview' });
export type FinishDocumentReviewInput = z.infer<typeof finishDocumentReviewSchema>;

export const finishedDocumentReviewSchema = z
  .object({
    added: z.number().int(),
    /** Kept, but their item exists by now (or no longer fits the event). */
    skipped: z.number().int(),
  })
  .meta({ id: 'FinishedDocumentReview' });
export type FinishedDocumentReviewDto = z.infer<typeof finishedDocumentReviewSchema>;

/** Whether an organizer can give Mila documents at all: AI and file storage are on. */
export const documentReviewAvailabilitySchema = z
  .object({ available: z.boolean() })
  .meta({ id: 'DocumentReviewAvailability' });
