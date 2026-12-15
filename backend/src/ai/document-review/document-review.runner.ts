import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { brusselsClock, brusselsDay } from '../../common/brussels-time.js';
import type { Database, Transaction } from '../../db/database.js';
import { PromotionRepository } from '../../features/promotion/promotion.repository.js';
import { FileStorage } from '../../storage/file-storage.js';
import type { DocumentReviewResult } from '../ai.types.js';
import type { Ask, FeatureRunner, RunContext } from '../runs/feature-runner.js';
import { OUTPUT_LANGUAGE, RunNotPossibleError } from '../runs/run-context.js';
import { locationLabel } from '../source-documents/source-document.js';
import { readSourceDocuments } from '../source-documents/source-documents.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import {
  buildDocumentReviewContext,
  type DocumentReviewContext,
} from './document-review.context.js';
import {
  budgetAreaSchema,
  eventAreaSchema,
  planningAreaSchema,
  tasksAreaSchema,
  type DocumentReviewOutput,
} from './document-review.output-schema.js';
import { planDocumentReview } from './document-review.plan.js';
import {
  DOCUMENT_REVIEW_PROMPT_VERSION,
  DOCUMENT_REVIEW_SYSTEM,
} from './document-review.prompt.js';
import { DocumentReviewRepository } from './document-review.repository.js';
import type { PlanState } from './plan-shared.js';

interface Loaded extends DocumentReviewContext {
  reviewId: string;
  members: { userId: string; name: string }[];
  documents: DocumentReviewResult['documents'];
}

/**
 * Reads an event's source documents and proposes what they say (docs/info.md §7.12). The proposals
 * still waiting are replaced; they show only in the document review.
 */
@Injectable()
export class DocumentReviewRunner implements FeatureRunner<Loaded, DocumentReviewOutput> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reviews: DocumentReviewRepository,
    private readonly suggestions: AiSuggestionsRepository,
    private readonly promotion: PromotionRepository,
    private readonly storage: FileStorage,
  ) {}

  async load({ run, event, today }: RunContext): Promise<Loaded> {
    const review = await this.reviews.find(event.id);
    if (!review || review.finishedAt) throw new RunNotPossibleError('No review is open');
    const sources = await this.reviews.listSources(review.id);
    const read = await readSourceDocuments(
      this.storage,
      sources.map(({ upload }) => upload),
    );
    const documents = sources.map(({ upload }): DocumentReviewResult['documents'][number] => {
      const failed = read.unreadable.find(({ uploadId }) => uploadId === upload.id);
      if (failed) return { uploadId: upload.id, state: 'unreadable', reason: failed.reason };
      const document = read.documents.find(({ uploadId }) => uploadId === upload.id);
      const last = document?.records.at(-1);
      if (!document || document.complete) return { uploadId: upload.id, state: 'read' };
      // Nothing of it fitted at all: as good as too long to read.
      if (!last) return { uploadId: upload.id, state: 'unreadable', reason: 'too_large' };
      return { uploadId: upload.id, state: 'cut', readUpTo: locationLabel(last.location) };
    });
    const readable = read.documents.filter(({ records }) => records.length > 0);
    if (readable.length === 0) {
      // Kept outside the run's transaction: the review says why, although the run failed.
      await this.reviews.setResult(this.db, review.id, {
        eventStartsAt: event.startsAt.toISOString(),
        eventEndsAt: event.endsAt.toISOString(),
        documents,
        notTaken: [],
        leftOut: 0,
      });
      throw new RunNotPossibleError('None of the documents can be read');
    }

    const members = await this.reviews.members(run.organizationId);
    const context = buildDocumentReviewContext({
      language: OUTPUT_LANGUAGE,
      today,
      reviewId: review.id,
      event: {
        name: event.name,
        eventType: event.eventType,
        startDate: brusselsDay(event.startsAt),
        startTime: brusselsClock(event.startsAt),
        endDate: brusselsDay(event.endsAt),
        endTime: brusselsClock(event.endsAt),
      },
      members,
      context: review.context,
      documents: readable.map((document) => ({
        ...document,
        subject: sources.find(({ upload }) => upload.id === document.uploadId)!.subject,
      })),
    });
    return { ...context, reviewId: review.id, members, documents };
  }

  /** Side by side: one answer with everything may not fit a call's time limit. */
  async generate(ask: Ask, { prompts }: Loaded): Promise<DocumentReviewOutput> {
    const request = {
      promptVersion: DOCUMENT_REVIEW_PROMPT_VERSION,
      system: DOCUMENT_REVIEW_SYSTEM,
    };
    const [event, tasks, planning, budget] = await Promise.all([
      ask({ ...request, schema: eventAreaSchema, prompt: prompts.event }),
      ask({ ...request, schema: tasksAreaSchema, prompt: prompts.tasks }),
      ask({ ...request, schema: planningAreaSchema, prompt: prompts.planning }),
      ask({ ...request, schema: budgetAreaSchema, prompt: prompts.budget }),
    ]);
    return { event, tasks, planning, budget };
  }

  async persist(
    tx: Transaction,
    { event, today, owner }: RunContext,
    { refs, memberRefs, members, reviewId, documents }: Loaded,
    output: DocumentReviewOutput,
  ) {
    const review = await this.reviews.lock(tx, event.id);
    if (!review || review.finishedAt) throw new RunNotPossibleError('No review is open');
    const state: PlanState = {
      today,
      event,
      audience: (await this.promotion.findAudience(event.id)) ?? null,
      members,
      memberRefs,
      ...(await this.reviews.existing(tx, owner.organizationId, event.id)),
    };
    const plan = planDocumentReview(output, refs, state);
    await this.suggestions.dismissPending(tx, event.id, ['document_proposal']);
    await this.suggestions.upsert(
      tx,
      plan.proposals.map((proposal) => ({ ...proposal, ...owner })),
    );
    await this.reviews.setResult(tx, reviewId, {
      eventStartsAt: event.startsAt.toISOString(),
      eventEndsAt: event.endsAt.toISOString(),
      documents,
      notTaken: plan.notTaken,
      leftOut: plan.leftOut,
    });
    // Everything it drops is uncited.
    return plan.dropped.map((title) => ({ title, reason: 'unbacked' }));
  }
}
