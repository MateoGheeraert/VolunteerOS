import { Module } from '@nestjs/common';
import { AiAvailabilityModule } from '../../ai/availability/ai-availability.module.js';
import { AiRunsModule } from '../../ai/runs/ai-runs.module.js';
import { AiSuggestionsModule } from '../../ai/suggestions/ai-suggestions.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { PromotionController } from './promotion.controller.js';
import { PromotionRepository } from './promotion.repository.js';
import { PromotionService } from './promotion.service.js';

/** The Promotie tab. Mila's plan itself (asking, accepting) is in the AI module. */
@Module({
  imports: [AiAvailabilityModule, AiRunsModule, AiSuggestionsModule, TasksModule],
  controllers: [PromotionController],
  providers: [PromotionService, PromotionRepository],
  // Mila's plan and the overview read the Publiek and the Promotie tasks.
  // Finishing a document review saves the Publiek through the service.
  exports: [PromotionRepository, PromotionService],
})
export class PromotionModule {}
