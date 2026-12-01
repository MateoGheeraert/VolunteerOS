import { ConflictException, Injectable } from '@nestjs/common';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { BudgetService } from '../../features/budget/budget.service.js';
import { assertWritable } from '../../features/events/event-status.js';
import { promotionGuardFor } from '../../features/promotion/promotion-rules.js';
import { PromotionRepository } from '../../features/promotion/promotion.repository.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { promoActionPayloadSchema } from '../ai.types.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import type { AcceptPromoActionsInput } from './promotion-plan.api-schemas.js';

/** Asking Mila for a promotion plan, and taking over her actions (docs/info.md §7.11). */
@Injectable()
export class PromotionPlanService {
  constructor(
    private readonly runs: AiRunsService,
    private readonly suggestions: AiSuggestionsService,
    private readonly promotion: PromotionRepository,
    private readonly tasks: TasksService,
    private readonly budget: BudgetService,
  ) {}

  /** Queues a plan run, when the Publiek and the date allow one; 409 otherwise. */
  async request(
    org: OrgContext,
    access: EventAccess,
    /** How to steer the plan: "meer Instagram, geen drukwerk". */
    instruction?: string,
  ): Promise<AiRunDto> {
    assertWritable(access.event);
    const audience = await this.promotion.findAudience(access.event.id);
    const guard = promotionGuardFor(access.event, audience);
    if (guard.state !== 'ready') {
      throw new ConflictException(`promotion: ${guard.blockedBy ?? guard.state}`);
    }
    return this.runs.request(org, access, 'promotion_plan', instruction);
  }

  /**
   * Creates a task per action (always labelled Promotie) and, when asked, an estimated expense
   * linked to it.
   */
  accept(org: OrgContext, access: EventAccess, input: AcceptPromoActionsInput): Promise<void> {
    return this.suggestions.accept(
      org,
      access,
      'promo_action',
      input.items,
      async (tx, item, { row, scope }) => {
        const payload = promoActionPayloadSchema.parse(row.payload);
        // In the transaction: an accept that fails leaves no label behind.
        const promotionLabel = await this.promotion.ensurePromotionLabel(
          scope,
          access.event.id,
          tx,
        );
        const labelIds = [...new Set([...(item.task.labelIds ?? []), promotionLabel.id])];
        const created = await this.tasks.createInTransaction(tx, scope, access, {
          ...item.task,
          labelIds,
        });
        if (item.addBudgetLine && payload.estimatedCostCents > 0) {
          await this.budget.createTaskExpenseInTransaction(tx, scope, access, {
            title: created.title,
            estimatedCents: payload.estimatedCostCents,
            taskId: created.id,
            labelIds: [promotionLabel.id],
          });
        }
      },
    );
  }
}
