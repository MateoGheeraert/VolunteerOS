import { describe, expect, it } from 'vitest';
import {
  costMillicents,
  FEATURE_MODELS,
  featureModels,
  MODEL_PRICES,
  providerOrder,
  type ModelId,
} from './model-catalog.js';

describe('costMillicents', () => {
  it('prices input and output tokens per million, in thousandths of a cent', () => {
    const price = { inputCentsPerMTok: 25, outputCentsPerMTok: 200 };
    // 2000 × 25 / 1000 + 500 × 200 / 1000 = 50 + 100
    expect(costMillicents(price, { inputTokens: 2000, outputTokens: 500 })).toBe(150);
  });

  it('rounds up, so a tiny call is never free', () => {
    const price = { inputCentsPerMTok: 1, outputCentsPerMTok: 1 };
    expect(costMillicents(price, { inputTokens: 1, outputTokens: 0 })).toBe(1);
  });
});

describe('providerOrder', () => {
  it('puts the chosen provider first and the other one after it when both have a key', () => {
    expect(providerOrder('anthropic', { openai: true, anthropic: true })).toEqual([
      'anthropic',
      'openai',
    ]);
    expect(providerOrder('openai', { openai: true, anthropic: true })).toEqual([
      'openai',
      'anthropic',
    ]);
  });

  it('only uses the chosen provider when the other has no key', () => {
    expect(providerOrder('anthropic', { openai: false, anthropic: true })).toEqual(['anthropic']);
  });

  it('is empty when the chosen provider has no key, even if the other has one', () => {
    expect(providerOrder('anthropic', { openai: true, anthropic: false })).toEqual([]);
  });
});

describe('featureModels', () => {
  const catalog = {
    ...FEATURE_MODELS,
    task_suggestions: { openai: 'openai:a', anthropic: 'anthropic:b' },
  } satisfies typeof FEATURE_MODELS;

  it("tries the feature's model on each provider, in the providers' order", () => {
    expect(featureModels('task_suggestions', ['anthropic', 'openai'], catalog)).toEqual([
      'anthropic:b',
      'openai:a',
    ]);
  });

  it('tries only the one provider when there is one', () => {
    expect(featureModels('task_suggestions', ['openai'], catalog)).toEqual(['openai:a']);
  });

  it('tries nothing without providers', () => {
    expect(featureModels('task_suggestions', [], catalog)).toEqual([]);
  });
});

describe('MODEL_PRICES', () => {
  it('has a price for every model a feature uses, so no call is booked at the unknown price', () => {
    const used = new Set<ModelId>(
      Object.values(FEATURE_MODELS).flatMap((models) => Object.values(models)),
    );
    expect([...used].filter((model) => !MODEL_PRICES[model])).toEqual([]);
  });
});
