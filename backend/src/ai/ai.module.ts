import { Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { BudgetModule } from '../features/budget/budget.module.js';
import { EventsModule } from '../features/events/events.module.js';
import { LabelsModule } from '../features/labels/labels.module.js';
import { PlanningModule } from '../features/planning/planning.module.js';
import { PromotionModule } from '../features/promotion/promotion.module.js';
import { SuppliersModule } from '../features/suppliers/suppliers.module.js';
import { TasksModule } from '../features/tasks/tasks.module.js';
import { UploadsModule } from '../features/uploads/uploads.module.js';
import { AiClient } from './ai-client.service.js';
import { AiUsageService } from './ai-usage.service.js';
import { AiEventController, AiOrganizationController } from './ai.controller.js';
import { AllocationInputs } from './allocation/allocation-inputs.service.js';
import { AllocationController } from './allocation/allocation.controller.js';
import { AllocationRunner } from './allocation/allocation.runner.js';
import { AllocationService } from './allocation/allocation.service.js';
import { AiAvailabilityModule } from './availability/ai-availability.module.js';
import { MilaChangesController } from './changes/mila-changes.controller.js';
import { MilaChangesRepository } from './changes/mila-changes.repository.js';
import { MilaChangesService } from './changes/mila-changes.service.js';
import { MilaChatAgent } from './chat/mila-chat.agent.js';
import { MilaChatController } from './chat/mila-chat.controller.js';
import { MilaChatRepository } from './chat/mila-chat.repository.js';
import { MilaChatService } from './chat/mila-chat.service.js';
import { MilaChatTools } from './chat/mila-chat.tools.js';
import { BudgetReviewController } from './budget-review/budget-review.controller.js';
import { BudgetReviewRunner } from './budget-review/budget-review.runner.js';
import { BudgetReviewService } from './budget-review/budget-review.service.js';
import {
  DocumentReviewAvailabilityController,
  DocumentReviewController,
} from './document-review/document-review.controller.js';
import { DocumentReviewRepository } from './document-review/document-review.repository.js';
import { DocumentReviewRunner } from './document-review/document-review.runner.js';
import { DocumentReviewService } from './document-review/document-review.service.js';
import { AI_MODEL_RESOLVER, createModelResolver } from './model-resolver.js';
import { PromotionPlanController } from './promotion-plan/promotion-plan.controller.js';
import { PromotionPlanRunner } from './promotion-plan/promotion-plan.runner.js';
import { PromotionPlanService } from './promotion-plan/promotion-plan.service.js';
import { RuleDraftsController } from './rule-drafts/rule-drafts.controller.js';
import { RuleDraftsService } from './rule-drafts/rule-drafts.service.js';
import { AiRunExecutor } from './runs/ai-run-executor.service.js';
import { AiRunWorker } from './runs/ai-run-worker.service.js';
import { AiRunsModule } from './runs/ai-runs.module.js';
import { ShiftSuggestionsController } from './shift-suggestions/shift-suggestions.controller.js';
import { ShiftSuggestionsRunner } from './shift-suggestions/shift-suggestions.runner.js';
import { ShiftSuggestionsService } from './shift-suggestions/shift-suggestions.service.js';
import { AiMemoryService } from './suggestions/ai-memory.service.js';
import { AiSuggestionsModule } from './suggestions/ai-suggestions.module.js';
import { AiSuggestionsService } from './suggestions/ai-suggestions.service.js';
import { TaskDraftsController } from './task-drafts/task-drafts.controller.js';
import { TaskDraftsService } from './task-drafts/task-drafts.service.js';
import { TaskSuggestionsController } from './task-suggestions/task-suggestions.controller.js';
import { TaskSuggestionsRunner } from './task-suggestions/task-suggestions.runner.js';
import { TaskSuggestionsService } from './task-suggestions/task-suggestions.service.js';

/**
 * The AI agent: the model client with its usage ledger and cap, the run worker, the API every
 * feature shares (suggestions, memory, usage), and one controller, service and (when queued)
 * runner per feature, and her chat. See docs/info.md "AI agent" and §7.13.
 */
@Module({
  imports: [
    AiAvailabilityModule,
    AiRunsModule,
    AiSuggestionsModule,
    EventsModule,
    TasksModule,
    BudgetModule,
    PlanningModule,
    PromotionModule,
    SuppliersModule,
    LabelsModule,
    UploadsModule,
  ],
  controllers: [
    AiEventController,
    AiOrganizationController,
    TaskSuggestionsController,
    TaskDraftsController,
    BudgetReviewController,
    PromotionPlanController,
    ShiftSuggestionsController,
    AllocationController,
    RuleDraftsController,
    DocumentReviewController,
    DocumentReviewAvailabilityController,
    MilaChatController,
    MilaChangesController,
  ],
  providers: [
    {
      provide: AI_MODEL_RESOLVER,
      inject: [ENV],
      useFactory: (env: Env) => createModelResolver(env),
    },
    AiClient,
    AiUsageService,
    AiRunExecutor,
    AiRunWorker,
    AiSuggestionsService,
    AiMemoryService,
    TaskSuggestionsService,
    TaskSuggestionsRunner,
    TaskDraftsService,
    BudgetReviewService,
    BudgetReviewRunner,
    PromotionPlanService,
    PromotionPlanRunner,
    ShiftSuggestionsService,
    ShiftSuggestionsRunner,
    AllocationService,
    AllocationRunner,
    AllocationInputs,
    RuleDraftsService,
    DocumentReviewRepository,
    DocumentReviewService,
    DocumentReviewRunner,
    MilaChatRepository,
    MilaChangesRepository,
    MilaChangesService,
    MilaChatTools,
    MilaChatAgent,
    MilaChatService,
  ],
})
export class AiModule {}
