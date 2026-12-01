import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';

/**
 * Whether Mila is available at all: with an API key she is, without one the app works on without
 * her. The one place that decides it, for the runs, the model client and every page.
 */
@Injectable()
export class AiAvailability {
  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled(): boolean {
    return this.env.OPENAI_API_KEY !== undefined;
  }
}
