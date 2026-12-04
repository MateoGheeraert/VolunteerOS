import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import { aiRunSchema } from '../ai.api-schemas.js';
import {
  documentReviewAvailabilitySchema,
  documentReviewSchema,
  finishDocumentReviewSchema,
  finishedDocumentReviewSchema,
  startDocumentReviewSchema,
  type FinishDocumentReviewInput,
  type StartDocumentReviewInput,
} from './document-review.api-schemas.js';
import { DocumentReviewService } from './document-review.service.js';

/** Setting up an event from documents: the source documents and their one-time review. */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/document-review')
export class DocumentReviewController {
  constructor(private readonly reviews: DocumentReviewService) {}

  @Post()
  @HttpCode(204)
  @RequireEventAccess('manage')
  start(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: startDocumentReviewSchema }) body: StartDocumentReviewInput,
  ) {
    return this.reviews.start(org, access, body);
  }

  @Get()
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: documentReviewSchema })
  get(@CurrentEventAccess() access: EventAccess) {
    return this.reviews.get(access);
  }

  @Post('read-again')
  @HttpCode(200)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: aiRunSchema })
  readAgain(@CurrentOrg() org: OrgContext, @CurrentEventAccess() access: EventAccess) {
    return this.reviews.readAgain(org, access);
  }

  @Post('finish')
  @HttpCode(200)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 200, standardSchema: finishedDocumentReviewSchema })
  finish(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: finishDocumentReviewSchema }) body: FinishDocumentReviewInput,
  ) {
    return this.reviews.finish(org, access, body);
  }
}

/** For the new-event form: there is no event yet. */
@ApiTags('ai')
@OrgScoped()
@Controller('ai/document-review')
export class DocumentReviewAvailabilityController {
  constructor(private readonly reviews: DocumentReviewService) {}

  @Get()
  @ApiResponse({ status: 200, standardSchema: documentReviewAvailabilitySchema })
  availability() {
    return { available: this.reviews.available };
  }
}
