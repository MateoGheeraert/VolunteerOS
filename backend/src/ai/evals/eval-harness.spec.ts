import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiFeatureEnum, type AiFeature } from '../../db/schema/index.js';
import { evalCase, EvalBudgetError, EvalHarness } from './eval-harness.js';
import { runEvalSets } from './eval-sets.js';

/** A harness whose model never answers usefully; no request leaves the test. */
function harness(only?: AiFeature, answer = '{}') {
  const lines: string[] = [];
  let calls = 0;
  const evals = new EvalHarness({
    resolver: {
      resolve: () =>
        new MockLanguageModelV4({
          doGenerate: async () => {
            calls++;
            return {
              content: [{ type: 'text', text: answer }],
              finishReason: { unified: 'stop', raw: undefined },
              usage: {
                inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 100, text: 100, reasoning: 0 },
              },
              warnings: [],
            };
          },
        }),
    },
    providers: ['openai'],
    maxCents: 1000,
    only,
    log: (line) => lines.push(line),
  });
  const prompts = () => lines.flatMap((line) => /Prompt ([a-z-]+)@/.exec(line)?.slice(1) ?? []);
  return { evals, lines, prompts, calls: () => calls };
}

describe('eval sets', () => {
  it.each([
    ['task_suggestions', 'task-suggestions'],
    ['task_drafting', 'task-drafts'],
    ['promotion_plan', 'promotion-plan'],
    ['shift_suggestions', 'shift-suggestions'],
    ['rule_drafting', 'rule-text'],
    ['allocation', 'rule-notes'],
    ['budget_review', 'budget-review'],
  ] as const)('%s alone runs only its own prompt', async (feature, prompt) => {
    const { evals, prompts, calls } = harness(feature);
    await runEvalSets(evals);
    expect(prompts()).toEqual([prompt]);
    expect(calls()).toBeGreaterThan(0);
  });

  /** Features without an eval set yet: the chat's evals come with card 146. */
  const WITHOUT_EVALS: readonly AiFeature[] = ['mila_chat'];

  it('runs every feature without a filter', async () => {
    const { evals, prompts } = harness();
    await runEvalSets(evals);
    expect(prompts()).toHaveLength(aiFeatureEnum.enumValues.length - WITHOUT_EVALS.length);
  });
});

describe('EvalHarness', () => {
  const testCase = evalCase({
    name: 'A case',
    schema: z.object({ title: z.string() }),
    system: 'You are Mila.',
    prompt: 'Hi',
    plan: (output) => output.title,
    checks: [
      { name: 'has a title', pass: (title) => title.length > 0 },
      { name: 'is short', pass: (title) => title.length < 5 },
    ],
    show: (title) => [title],
  });

  it('counts failed checks and the cost, and hands the plans back', async () => {
    const { evals } = harness(undefined, JSON.stringify({ title: 'Tent huren' }));
    const plans = await evals.run('task_suggestions', 'test@1', [testCase]);
    expect([...plans.values()][0]?.get('A case')).toBe('Tent huren');
    expect(evals.failures).toBe(1);
    expect(evals.spentMillicents).toBeGreaterThan(0);
  });

  it('fails a case whose output never fits, after the app’s one retry', async () => {
    const { evals, calls } = harness(undefined, '{}');
    await evals.run('task_suggestions', 'test@1', [testCase]);
    expect(calls()).toBe(2);
    expect(evals.failures).toBe(1);
  });

  it('stops at the cost limit', async () => {
    const { evals } = harness(undefined, JSON.stringify({ title: 'Tent' }));
    evals.spentMillicents = 1000 * 1000;
    await expect(evals.run('task_suggestions', 'test@1', [testCase])).rejects.toThrow(
      EvalBudgetError,
    );
  });
});
