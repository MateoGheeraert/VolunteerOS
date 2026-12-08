/**
 * Live evaluation of the AI prompts: `pnpm ai:eval` (needs OPENAI_API_KEY, ANTHROPIC_API_KEY or
 * both). Runs every case against the feature's model on each provider with a key, from
 * src/ai/model-catalog.ts, applies the server's
 * planning rules, and checks the result. Prints a table with the cost, and fails when a check
 * fails or the run would cost more than AI_EVAL_MAX_CENTS (default 50).
 *
 * Run it before merging any change to a prompt, an output schema or a model. CI runs it only on
 * pull requests that touch src/ai. `AI_EVAL_ONLY=<feature>` (e.g. promotion_plan) runs one feature.
 */
import { loadEnv } from '../../config/env.js';
import { aiFeatureEnum } from '../../db/schema/index.js';
import { AI_PROVIDERS } from '../model-catalog.js';
import { createModelResolver } from '../model-resolver.js';
import { EvalBudgetError, EvalHarness } from './eval-harness.js';
import { runEvalSets } from './eval-sets.js';

const env = loadEnv({
  // The evals need no database or app secrets; loadEnv only checks they look valid.
  DATABASE_URL: 'postgres://unused@localhost/unused',
  APP_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  INTERNAL_API_SECRET: 'x'.repeat(32),
  ...process.env,
});

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const keys = { openai: env.OPENAI_API_KEY, anthropic: env.ANTHROPIC_API_KEY };
  const providers = AI_PROVIDERS.filter((provider) => keys[provider] !== undefined);
  if (providers.length === 0) {
    stop('Neither OPENAI_API_KEY nor ANTHROPIC_API_KEY is set: nothing to evaluate.');
  }
  const asked = process.env.AI_EVAL_ONLY;
  const only = aiFeatureEnum.enumValues.find((feature) => feature === asked);
  if (asked && !only) stop(`AI_EVAL_ONLY: ${asked} is not a feature.`);

  const evals = new EvalHarness({
    resolver: createModelResolver(env),
    providers,
    maxCents: Number(process.env.AI_EVAL_MAX_CENTS ?? 50),
    only,
  });
  try {
    await runEvalSets(evals);
  } catch (error) {
    if (error instanceof EvalBudgetError) stop(error.message);
    throw error;
  }
  console.log(`\nTotal cost: ${(evals.spentMillicents / 1000).toFixed(2)} euro cents`);
  if (evals.failures > 0) stop(`${evals.failures} check(s) failed.`);
}

await main();
