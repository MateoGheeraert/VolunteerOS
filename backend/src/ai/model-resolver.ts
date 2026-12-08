import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import type { Env } from '../config/env.js';
import type { AiProvider, ModelId } from './model-catalog.js';

/**
 * Turns a model from the catalog (model-catalog.ts) into an AI SDK model, with the client of the
 * provider in its id. A token so tests can swap in mock models (`ai/test`).
 */
export const AI_MODEL_RESOLVER = Symbol('AI_MODEL_RESOLVER');
export interface AiModelResolver {
  resolve(model: ModelId): LanguageModel;
}

export function createModelResolver(
  env: Pick<Env, 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY'>,
): AiModelResolver {
  const clients: Record<AiProvider, ((name: string) => LanguageModel) | null> = {
    openai: env.OPENAI_API_KEY ? createOpenAI({ apiKey: env.OPENAI_API_KEY }) : null,
    anthropic: env.ANTHROPIC_API_KEY ? createAnthropic({ apiKey: env.ANTHROPIC_API_KEY }) : null,
  };
  return {
    resolve: (model) => {
      const [provider, name] = splitModelId(model);
      const client = clients[provider];
      if (!client) throw new Error(`AI is off for ${provider}: its API key is not set`);
      return client(name);
    },
  };
}

function splitModelId(model: ModelId): [AiProvider, string] {
  const at = model.indexOf(':');
  return [model.slice(0, at) as AiProvider, model.slice(at + 1)];
}
