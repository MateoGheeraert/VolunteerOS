import { Inject, Injectable, Logger } from '@nestjs/common';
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
    const keys = {
      openai: env.OPENAI_API_KEY !== undefined,
      anthropic: env.ANTHROPIC_API_KEY !== undefined,
    };
    this.providers = providerOrder(env.AI_PROVIDER, keys);
    // Only the other provider's key: easy to miss, as the app works on without her.
    if (!keys[env.AI_PROVIDER] && (keys.openai || keys.anthropic)) {
      new Logger(AiAvailability.name).warn(
        `AI_PROVIDER is ${env.AI_PROVIDER} but its API key is not set: Mila is off.`,
      );
    }
  }

  get enabled(): boolean {
    return this.providers.length > 0;
  }
}
