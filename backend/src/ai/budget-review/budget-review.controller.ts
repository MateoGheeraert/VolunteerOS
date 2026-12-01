import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentEventAccess, OrgScoped, RequireEventAccess } from '../../authz/authz.decorators.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import { CurrentOrg, type OrgContext } from '../../authz/org-context.js';
import { aiRunSchema, askMilaSchema, type AskMilaInput } from '../ai.api-schemas.js';
import {
  acceptBudgetLinesSchema,
  type AcceptBudgetLinesInput,
} from './budget-review.api-schemas.js';
import { BudgetReviewService } from './budget-review.service.js';

/**
 * "Mila, bekijk mijn begroting" on one event. Accepting changes it, so everything here needs
 * 'manage'. Rejecting and the event's state and stream are the shared routes under /ai.
 */
@ApiTags('ai')
@OrgScoped()
@Controller('events/:eventId/ai/budget-review')
export class BudgetReviewController {
  constructor(private readonly reviews: BudgetReviewService) {}

  /** Queues a review; the result arrives on the stream. */
  @Post()
  @HttpCode(202)
  @RequireEventAccess('manage')
  @ApiResponse({ status: 202, standardSchema: aiRunSchema })
  request(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: askMilaSchema }) body: AskMilaInput,
  ) {
    return this.reviews.request(org, access, body.instruction);
  }

  @Post('accept')
  @HttpCode(204)
  @RequireEventAccess('manage')
  accept(
    @CurrentOrg() org: OrgContext,
    @CurrentEventAccess() access: EventAccess,
    @Body({ schema: acceptBudgetLinesSchema }) body: AcceptBudgetLinesInput,
  ) {
    return this.reviews.accept(org, access, body);
  }
}
