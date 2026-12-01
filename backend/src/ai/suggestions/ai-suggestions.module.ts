import { Module } from '@nestjs/common';
import { AiSuggestionsRepository } from './ai-suggestions.repository.js';

/**
 * Reading and saving suggestions. Separate from AiModule so pages that show them (promotion, the
 * overview) can import it without depending on the AI features, which use those pages' services.
 */
@Module({
  providers: [AiSuggestionsRepository],
  exports: [AiSuggestionsRepository],
})
export class AiSuggestionsModule {}
