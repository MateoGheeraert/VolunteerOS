import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { providerOrder, type AiProvider } from '../model-catalog.js';

/**
 * Whether Mila is available at all: with the chosen provider's API key she is, without it the app
 * works on without her. The one place that decides it, for the runs, the model client and every
 * page.
 */
@Injectable()
export class AiAvailability {
  /** The providers to call, in order: `AI_PROVIDER` first, the other as fallback. */
  readonly providers: readonly AiProvider[];

  constructor(@Inject(ENV) env: Env) {
    this.providers = providerOrder(env.AI_PROVIDER, {
      openai: env.OPENAI_API_KEY !== undefined,
      anthropic: env.ANTHROPIC_API_KEY !== undefined,
    });
  }

  get enabled(): boolean {
    return this.providers.length > 0;
  }
}
