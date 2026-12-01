import { Module } from '@nestjs/common';
import { AiAvailability } from './ai-availability.js';

/** Separate from AiModule, so any feature can ask whether Mila is available. */
@Module({
  providers: [AiAvailability],
  exports: [AiAvailability],
})
export class AiAvailabilityModule {}
