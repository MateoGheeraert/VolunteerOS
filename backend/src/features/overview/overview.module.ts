import { Module } from '@nestjs/common';
import { AiAvailabilityModule } from '../../ai/availability/ai-availability.module.js';
import { AiSuggestionsModule } from '../../ai/suggestions/ai-suggestions.module.js';
import { PromotionModule } from '../promotion/promotion.module.js';
import { OverviewController } from './overview.controller.js';
import { OverviewRepository } from './overview.repository.js';
import { OverviewService } from './overview.service.js';

@Module({
  imports: [AiAvailabilityModule, AiSuggestionsModule, PromotionModule],
  controllers: [OverviewController],
  providers: [OverviewService, OverviewRepository],
})
export class OverviewModule {}
