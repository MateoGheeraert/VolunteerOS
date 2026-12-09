import type { AiFeature } from '../db/schema/index.js';

/** The model providers Mila can run on. `AI_PROVIDER` picks one; each needs its own API key. */
export const AI_PROVIDERS = ['openai', 'anthropic'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** A model as the usage ledger records it: `provider:model`. */
export type ModelId = `${AiProvider}:${string}`;

/**
 * Which model each feature uses on each provider, in code: features differ in what they need
 * (cheap and fast for extraction, stronger for planning). The chosen provider's model is tried
 * first; when the other provider has a key too, its model is the fallback (down, timeout, rate
 * limit, invalid output twice). Changing a model means running `pnpm ai:eval` for that feature.
 */
export const FEATURE_MODELS: Record<AiFeature, Record<AiProvider, ModelId>> = {
  task_suggestions: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  task_drafting: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  promotion_plan: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  shift_suggestions: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  rule_drafting: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  allocation: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  budget_review: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  document_review: { openai: 'openai:gpt-5.4-mini', anthropic: 'anthropic:claude-haiku-5-5' },
  // A tool loop over several steps needs more than extraction does (docs/info.md §7.13).
  mila_chat: { openai: 'openai:gpt-5.4', anthropic: 'anthropic:claude-sonnet-5-5' },
};

export interface ModelPrice {
  /** Euro cents per million input tokens. */
  inputCentsPerMTok: number;
  /** Euro cents per million output tokens. */
  outputCentsPerMTok: number;
}

/**
 * What each model costs, for the usage ledger and the monthly cap. Fill in every model used in
 * FEATURE_MODELS from the provider's price page, converted to euro cents.
 *
 * From https://developers.openai.com/api/docs/pricing (standard tier, checked 2026-12-08) and
 * Anthropic's price list (checked 2026-12-08). The dollar prices are taken 1:1 as euro, which errs
 * on the high side while the euro is worth more than the dollar. Cached input is cheaper, but the
 * ledger books every input token at full price.
 */
export const MODEL_PRICES: Partial<Record<ModelId, ModelPrice>> = {
  // $2.50 input, $0.25 cached input, $15.00 output per million tokens (up to 272K input tokens).
  'openai:gpt-5.4': { inputCentsPerMTok: 250, outputCentsPerMTok: 1500 },
  // $0.75 input, $0.075 cached input, $4.50 output per million tokens.
  'openai:gpt-5.4-mini': { inputCentsPerMTok: 75, outputCentsPerMTok: 450 },
  // $0.10 input, $0.50 output per million tokens, for prompts up to 100K tokens (ours are far
  // smaller).
  'anthropic:claude-haiku-5-5': { inputCentsPerMTok: 10, outputCentsPerMTok: 50 },
  // $2 input, $10 output per million tokens.
  'anthropic:claude-sonnet-5-5': { inputCentsPerMTok: 200, outputCentsPerMTok: 1000 },
};

/**
 * Used for a model missing from MODEL_PRICES. Deliberately high, so a forgotten entry makes the
 * cap kick in early rather than never.
 */
export const UNKNOWN_MODEL_PRICE: ModelPrice = { inputCentsPerMTok: 500, outputCentsPerMTok: 2000 };

export const priceOf = (model: ModelId): ModelPrice => MODEL_PRICES[model] ?? UNKNOWN_MODEL_PRICE;

/** Cost of a call in thousandths of a euro cent, rounded up. */
export function costMillicents(
  price: ModelPrice,
  usage: { inputTokens: number; outputTokens: number },
): number {
  const millicents =
    (usage.inputTokens * price.inputCentsPerMTok + usage.outputTokens * price.outputCentsPerMTok) /
    1000;
  return Math.ceil(millicents);
}

/**
 * The providers to call, in order: the chosen one first, then the other when it has a key too.
 * Empty when the chosen provider has no key: then Mila is off, even if the other one has a key.
 */
export function providerOrder(
  chosen: AiProvider,
  hasKey: Record<AiProvider, boolean>,
): AiProvider[] {
  if (!hasKey[chosen]) return [];
  return [chosen, ...AI_PROVIDERS.filter((provider) => provider !== chosen && hasKey[provider])];
}

/** The models a feature tries, in order: its model on each provider. */
export function featureModels(
  feature: AiFeature,
  providers: readonly AiProvider[],
  catalog: typeof FEATURE_MODELS = FEATURE_MODELS,
): ModelId[] {
  return providers.map((provider) => catalog[feature][provider]);
}
