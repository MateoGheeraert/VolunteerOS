import type { AiFeature } from '../../db/schema/index.js';
import { generateStructured, type StructuredPrompt } from '../generate-structured.js';
import {
  costMillicents,
  featureModels,
  priceOf,
  type AiProvider,
  type ModelId,
} from '../model-catalog.js';
import type { AiModelResolver } from '../model-resolver.js';

export interface EvalOptions {
  resolver: AiModelResolver;
  /** The providers with a key: each feature's model on every one of them is evaluated. */
  providers: readonly AiProvider[];
  /** Stops before a case that would start beyond this cost. */
  maxCents: number;
  /** Only this feature's cases; undefined: all of them. */
  only?: AiFeature | undefined;
  log?: (line: string) => void;
}

/** One case: what the model is asked, what the server makes of it, and what must hold. */
export interface EvalCase<T, Plan> extends StructuredPrompt<T> {
  name: string;
  /** Turns the model's output into what the app would save, with the app's own planner. */
  plan: (output: T) => Plan;
  checks: { name: string; pass: (plan: Plan) => boolean }[];
  /** The result in a few lines, for reading along. */
  show: (plan: Plan) => string[];
}

/** A case, with its types taken from its schema and planner. */
export const evalCase = <T, Plan>(testCase: EvalCase<T, Plan>): EvalCase<T, Plan> => testCase;

/** The cost limit was reached: the remaining cases don't run. */
export class EvalBudgetError extends Error {}

/**
 * Runs eval cases the way the app would (`generateStructured`, so the same timeout, retry and
 * output validation), on each of the feature's models by itself: a fallback has to pass too.
 */
export class EvalHarness {
  spentMillicents = 0;
  failures = 0;
  private readonly log: (line: string) => void;

  constructor(private readonly options: EvalOptions) {
    this.log = options.log ?? console.log;
  }

  /** Runs one prompt's cases, unless another feature was asked for. Returns the plans per model. */
  async run<T, Plan>(
    feature: AiFeature,
    promptVersion: string,
    cases: EvalCase<T, Plan>[],
  ): Promise<Map<ModelId, Map<string, Plan>>> {
    const plans = new Map<ModelId, Map<string, Plan>>();
    const { only } = this.options;
    if (only && only !== feature) return plans;
    this.log(`\nPrompt ${promptVersion}\n`);
    for (const model of featureModels(feature, this.options.providers)) {
      const ofModel = new Map<string, Plan>();
      plans.set(model, ofModel);
      for (const testCase of cases) {
        const plan = await this.runCase(model, testCase);
        if (plan !== undefined) ofModel.set(testCase.name, plan);
      }
    }
    return plans;
  }

  /** A check over several cases' plans. */
  check(model: ModelId, name: string, ok: boolean): void {
    if (!ok) this.failures++;
    this.log(`${model} · ${ok ? '✓' : '✗'} ${name}`);
  }

  private async runCase<T, Plan>(
    model: ModelId,
    testCase: EvalCase<T, Plan>,
  ): Promise<Plan | undefined> {
    const { resolver, maxCents } = this.options;
    if (this.spentMillicents / 1000 >= maxCents) {
      throw new EvalBudgetError(`Stopped: the cost limit of ${maxCents} cents was reached.`);
    }
    const started = Date.now();
    let cost = 0;
    try {
      const { output } = await generateStructured(testCase, {
        models: [model],
        resolver,
        afterCall: (call) => {
          cost += costMillicents(priceOf(model), call);
          if (call.error) this.log(`  ${call.outcome}: ${call.error}`);
        },
      });
      const plan = testCase.plan(output);
      const results = testCase.checks.map((check) => ({ ...check, ok: check.pass(plan) }));
      this.failures += results.filter((check) => !check.ok).length;
      this.log(
        `${model} · ${testCase.name} · ${Date.now() - started} ms · ${(cost / 1000).toFixed(2)} ct`,
      );
      for (const check of results) this.log(`  ${check.ok ? '✓' : '✗'} ${check.name}`);
      for (const line of testCase.show(plan)) this.log(`  ${line}`);
      return plan;
    } catch (error) {
      this.failures++;
      this.log(`${model} · ${testCase.name} · ERROR ${String(error)}`);
      return undefined;
    } finally {
      this.spentMillicents += cost;
    }
  }
}

/** The line listing what a planner left out, if anything. */
export const showDropped = (dropped: readonly unknown[]): string[] =>
  dropped.length > 0 ? [`dropped: ${JSON.stringify(dropped)}`] : [];
