import { generateText, stepCountIs, tool } from 'ai';
import { z } from 'zod';
import type { AiFeature } from '../../db/schema/index.js';
import { RefRegistry, resolveMarkers } from '../chat/chat-refs.js';
import { CHAT_LIMITS } from '../chat/chat-rules.js';
import { formatEditions, type EditionLine } from '../chat/chat-tool-format.js';
import { PROPOSAL_FEATURES, startOutcomeText } from '../chat/chat-proposals.js';
import {
  CHANGE_TOOL,
  CHAT_TOOLS,
  isProposalTool,
  type ChatSource,
  type ChatTool,
} from '../chat/chat.types.js';
import {
  CHAT_TOOL_DESCRIPTIONS,
  editionInput,
  milaChatSystem,
  changeInput,
  proposalInput,
  type ChangeInput,
  type ProposalInput,
} from '../chat/mila-chat.prompt.js';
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

/** What Mila made of a chat case: her answer after the server dropped unknown markers. */
export interface ChatEvalAnswer {
  /** Her text, markers to records no tool returned already dropped. */
  text: string;
  /** Refs she wrote that no tool returned (dropped from `text`). */
  unknownRefs: string[];
  sources: ChatSource[];
  /**
   * The tools she called, in order, with the edition she asked for, or for a proposal tool the
   * request she passed on.
   */
  called: {
    tool: ChatTool;
    edition: string | undefined;
    request?: string;
    only?: boolean;
    /** For propose_changes: what she proposed, each with the id her ref stood for. */
    changes?: (ChangeInput['changes'][number] & { itemId: string | undefined })[];
  }[];
}

/**
 * A chat case: one question on a fixed event, what each read tool returns there, and what must
 * hold of her answer. A read tool left out answers that there is nothing; a proposal tool left out
 * answers that its run started.
 */
export interface ChatEvalCase {
  name: string;
  question: string;
  today: string;
  /** The event of the chat first, then its previous editions. */
  editions: EditionLine[];
  tools: Partial<Record<ChatTool, (refs: RefRegistry, edition: string | undefined) => string>>;
  checks: { name: string; pass: (answer: ChatEvalAnswer) => boolean }[];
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

  /**
   * Runs the chat's cases the way a turn runs (the AI SDK's tool loop with her prompt, tool
   * descriptions and step limit), on each of the feature's models by itself.
   */
  async runChat(feature: AiFeature, promptVersion: string, cases: ChatEvalCase[]): Promise<void> {
    const { only } = this.options;
    if (only && only !== feature) return;
    this.log(`\nPrompt ${promptVersion}\n`);
    for (const model of featureModels(feature, this.options.providers)) {
      for (const testCase of cases) await this.runChatCase(model, testCase);
    }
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
  private async runChatCase(model: ModelId, testCase: ChatEvalCase): Promise<void> {
    const { resolver, maxCents } = this.options;
    if (this.spentMillicents / 1000 >= maxCents) {
      throw new EvalBudgetError(`Stopped: the cost limit of ${maxCents} cents was reached.`);
    }
    const started = Date.now();
    const refs = new RefRegistry();
    const called: ChatEvalAnswer['called'] = [];
    const editions = formatEditions(testCase.editions, refs);
    const tools = Object.fromEntries(
      CHAT_TOOLS.map((name) => [
        name,
        name === CHANGE_TOOL
          ? tool({
              description: CHAT_TOOL_DESCRIPTIONS[name],
              inputSchema: changeInput,
              execute: async ({ changes }: ChangeInput) => {
                called.push({
                  tool: name,
                  edition: undefined,
                  changes: changes.map((change) => ({
                    ...change,
                    itemId: change.item ? refs.get(change.item)?.id : undefined,
                  })),
                });
                return [
                  ...changes.map(
                    (change) => `✓ Voorgesteld: ${change.item ?? change.type} (${change.action})`,
                  ),
                  'De voorstellen verschijnen onder je antwoord, met knoppen. Zeg kort wat je voorstelde.',
                ].join('\n');
              },
            })
          : isProposalTool(name)
            ? tool({
                description: CHAT_TOOL_DESCRIPTIONS[name],
                inputSchema: proposalInput,
                execute: async ({ request, only }: ProposalInput) => {
                  called.push({ tool: name, edition: undefined, request, only });
                  return (
                    testCase.tools[name]?.(refs, undefined) ??
                    startOutcomeText('started', PROPOSAL_FEATURES[name])
                  );
                },
              })
            : tool({
                description: CHAT_TOOL_DESCRIPTIONS[name],
                inputSchema: name === 'list_editions' ? z.object({}) : editionInput,
                execute: async (input: { edition?: string | undefined }) => {
                  called.push({ tool: name, edition: input.edition });
                  if (name === 'list_editions') return editions;
                  return testCase.tools[name]?.(refs, input.edition) ?? 'Niets gevonden.';
                },
              }),
      ]),
    );
    let cost = 0;
    try {
      const result = await generateText({
        model: resolver.resolve(model),
        system: milaChatSystem({ today: testCase.today, editions }),
        messages: [{ role: 'user', content: testCase.question }],
        tools,
        stopWhen: stepCountIs(CHAT_LIMITS.stepsPerTurn),
        maxRetries: 1,
        timeout: CHAT_LIMITS.turnTimeoutMs,
      });
      cost = costMillicents(priceOf(model), {
        inputTokens: result.totalUsage.inputTokens ?? 0,
        outputTokens: result.totalUsage.outputTokens ?? 0,
      });
      const { text, sources } = resolveMarkers(result.text, refs);
      const answer: ChatEvalAnswer = {
        text,
        unknownRefs: [...result.text.matchAll(/\[([A-Z]\d+(?:\s*,\s*[A-Z]\d+)*)\]/g)]
          .flatMap((marker) => (marker[1] ?? '').split(',').map((ref) => ref.trim()))
          .filter((ref) => refs.get(ref) === undefined),
        sources,
        called,
      };
      const results = testCase.checks.map((check) => ({ ...check, ok: check.pass(answer) }));
      this.failures += results.filter((check) => !check.ok).length;
      this.log(
        `${model} · ${testCase.name} · ${result.steps.length} steps · ${Date.now() - started} ms · ${(cost / 1000).toFixed(2)} ct`,
      );
      for (const check of results) this.log(`  ${check.ok ? '✓' : '✗'} ${check.name}`);
      this.log(
        `  tools: ${called.map((c) => `${c.tool}(${c.request ?? c.edition ?? ''}${c.only ? ', only' : ''})`).join(', ')}`,
      );
      this.log(`  ${text.replace(/\s+/g, ' ').slice(0, 300)}`);
    } catch (error) {
      this.failures++;
      this.log(`${model} · ${testCase.name} · ERROR ${String(error)}`);
    } finally {
      this.spentMillicents += cost;
    }
  }
}

/** The line listing what a planner left out, if anything. */
export const showDropped = (dropped: readonly unknown[]): string[] =>
  dropped.length > 0 ? [`dropped: ${JSON.stringify(dropped)}`] : [];
