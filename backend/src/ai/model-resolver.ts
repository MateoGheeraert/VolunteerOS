import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import type { Env } from '../config/env.js';
import type { ModelId } from './model-catalog.js';

/**
 * Turns a model from the catalog (model-catalog.ts) into an AI SDK model. A token so tests can
 * swap in mock models (`ai/test`).
 */
export const AI_MODEL_RESOLVER = Symbol('AI_MODEL_RESOLVER');
export interface AiModelResolver {
  resolve(model: ModelId): LanguageModel;
}

export function createModelResolver(env: Pick<Env, 'OPENAI_API_KEY'>): AiModelResolver {
  const openai = env.OPENAI_API_KEY ? createOpenAI({ apiKey: env.OPENAI_API_KEY }) : null;
  return {
    resolve: (model) => {
      if (!openai) throw new Error('AI is off: OPENAI_API_KEY is not set');
      return openai(model.slice('openai:'.length));
    },
  };
}
