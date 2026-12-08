import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AiFeature, AiTrigger } from '../db/schema/index.js';
import { AiUsageService } from './ai-usage.service.js';
import { AiAvailability } from './availability/ai-availability.js';
import {
  AiUnavailableError,
  generateStructured,
  type StructuredPrompt,
  type StructuredResult,
} from './generate-structured.js';
import { costMillicents, featureModels, priceOf } from './model-catalog.js';
import { AI_MODEL_RESOLVER, type AiModelResolver } from './model-resolver.js';

export interface GenerateRequest<T> extends StructuredPrompt<T> {
  /** The run the call belongs to: its usage is booked on the run's organization. */
  run: { id: string; organizationId: string; trigger: AiTrigger };
  feature: AiFeature;
  promptVersion: string;
}

/**
 * The one way the app calls a model: `generateStructured` with the feature's models, where every
 * call is booked in the usage ledger, and none is made once the organization reached its monthly
 * cap.
 */
@Injectable()
export class AiClient {
  private readonly logger = new Logger(AiClient.name);

  constructor(
    @Inject(AI_MODEL_RESOLVER) private readonly resolver: AiModelResolver,
    private readonly availability: AiAvailability,
    private readonly usage: AiUsageService,
  ) {}

  async generate<T>(request: GenerateRequest<T>): Promise<StructuredResult<T>> {
    if (!this.availability.enabled) {
      throw new AiUnavailableError(
        'not_configured',
        "AI is off: the chosen provider's key is not set",
      );
    }
    const { run, feature, promptVersion } = request;
    const booked = {
      organizationId: run.organizationId,
      runId: run.id,
      feature,
      trigger: run.trigger,
      promptVersion,
    };
    return generateStructured(request, {
      models: featureModels(feature, this.availability.providers),
      resolver: this.resolver,
      beforeCall: async (call) => {
        if (await this.usage.withinCap(run.organizationId, run.trigger)) return;
        await this.usage.record({
          ...booked,
          ...call,
          outcome: 'cap_reached',
          inputTokens: 0,
          outputTokens: 0,
          costMillicents: 0,
          durationMs: 0,
        });
        throw new AiUnavailableError('cap_reached', 'The monthly AI budget is used up');
      },
      afterCall: async (call) => {
        await this.usage.record({
          ...booked,
          ...call,
          costMillicents: costMillicents(priceOf(call.model), call),
        });
        if (call.error) {
          this.logger.warn(`${feature} on ${call.model} failed (${call.outcome}): ${call.error}`);
        }
      },
    });
  }
}
