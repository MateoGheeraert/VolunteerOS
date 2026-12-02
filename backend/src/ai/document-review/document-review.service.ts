import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { recordActivity } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database } from '../../db/database.js';
import { assertWritable } from '../../features/events/event-status.js';
import { FileStorage } from '../../storage/file-storage.js';
import { AiAvailability } from '../availability/ai-availability.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { SOURCE_DOCUMENT_TYPES } from '../source-documents/source-documents.js';
import type { StartDocumentReviewInput } from './document-review.api-schemas.js';
import { DocumentReviewRepository } from './document-review.repository.js';

/**
 * Setting up an event from documents (docs/info.md §7.12). Routes have already authorized the
 * event for 'manage'.
 */
@Injectable()
export class DocumentReviewService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reviews: DocumentReviewRepository,
    private readonly availability: AiAvailability,
    private readonly runs: AiRunsService,
    private readonly storage: FileStorage,
  ) {}

  get available(): boolean {
    return this.availability.enabled && this.storage.enabled;
  }

  /** Gives Mila the event's documents to read. Once per event: a second time is a 409. */
  async start(
    org: OrgContext,
    access: EventAccess,
    input: StartDocumentReviewInput,
  ): Promise<void> {
    const eventId = access.event.id;
    assertWritable(access.event);
    if (!this.available) throw new ConflictException('unavailable: AI or file storage is off');

    const ids = input.sources.map(({ uploadId }) => uploadId);
    const files = await this.reviews.findEventFiles(org.organizationId, eventId, ids);
    if (files.length !== ids.length) {
      throw new BadRequestException('sources: not all are files of this event');
    }
    if (files.some((file) => !SOURCE_DOCUMENT_TYPES.includes(file.mimeType))) {
      throw new BadRequestException('sources: Mila reads .docx, .xlsx, .csv and .txt');
    }

    await this.db.transaction(async (tx) => {
      const review = await this.reviews.insert(
        tx,
        {
          organizationId: org.organizationId,
          eventId,
          context: input.context || null,
          createdByUserId: org.userId,
        },
        input.sources,
      );
      if (!review) throw new ConflictException('exists: this event has a document review already');
      await recordActivity(tx, org, {
        action: 'created',
        entityType: 'document_review',
        entity: review,
        before: null,
        eventId,
      });
      await this.runs.enqueue(
        {
          organizationId: org.organizationId,
          eventId,
          feature: 'document_review',
          trigger: 'on_demand',
          requestedByUserId: org.userId,
        },
        tx,
      );
    });
  }
}
