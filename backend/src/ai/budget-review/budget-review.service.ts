import { Injectable } from '@nestjs/common';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { BudgetService } from '../../features/budget/budget.service.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import type { AcceptBudgetLinesInput } from './budget-review.api-schemas.js';

/** "Mila, bekijk mijn begroting": missing budget lines and an insight, and taking lines over. */
@Injectable()
export class BudgetReviewService {
  constructor(
    private readonly runs: AiRunsService,
    private readonly suggestions: AiSuggestionsService,
    private readonly budget: BudgetService,
  ) {}

  request(
    org: OrgContext,
    access: EventAccess,
    /** What the organizer tells her to take into account ("de zaal is gratis dit jaar"). */
    instruction?: string,
  ): Promise<AiRunDto> {
    return this.runs.request(org, access, 'budget_review', instruction);
  }

  /**
   * Creates the budget lines as edited in the form (or as proposed). Never more than the organizer
   * sent: Mila's estimate is only what the form started from.
   */
  accept(org: OrgContext, access: EventAccess, input: AcceptBudgetLinesInput): Promise<void> {
    return this.suggestions.accept(
      org,
      access,
      'budget_line',
      input.items,
      (tx, { entry }, { scope }) => this.budget.createInTransaction(tx, scope, access, entry),
    );
  }
}
