import { Module } from '@nestjs/common';
import { AiAvailabilityModule } from '../availability/ai-availability.module.js';
import { AiRunsService } from './ai-runs.service.js';

/**
 * Starting AI runs. Separate from AiModule so features that trigger runs (events) can import it
 * without depending on the AI features, which themselves use those features' services.
 */
@Module({
  imports: [AiAvailabilityModule],
  providers: [AiRunsService],
  exports: [AiRunsService],
})
export class AiRunsModule {}
