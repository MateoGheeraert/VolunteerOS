import { AI_EVENT_FIELDS } from '../ai.types.js';
import { buildBudgetReviewContext } from '../budget-review/budget-review.context.js';
import { budgetReviewOutputSchema } from '../budget-review/budget-review.output-schema.js';
import { onlyAsked, planBudgetReview } from '../budget-review/budget-review.plan.js';
import {
  BUDGET_REVIEW_PROMPT_VERSION,
  budgetReviewPrompt,
} from '../budget-review/budget-review.prompt.js';
import { buildDocumentReviewContext } from '../document-review/document-review.context.js';
import {
  budgetAreaSchema,
  eventAreaSchema,
  planningAreaSchema,
  tasksAreaSchema,
  type DocumentReviewOutput,
} from '../document-review/document-review.output-schema.js';
import {
  planDocumentReview,
  type DocumentReviewPlan,
} from '../document-review/document-review.plan.js';
import {
  DOCUMENT_REVIEW_PROMPT_VERSION,
  DOCUMENT_REVIEW_SYSTEM,
} from '../document-review/document-review.prompt.js';
import { buildPromotionPlanContext } from '../promotion-plan/promotion-plan.context.js';
import { promotionPlanOutputSchema } from '../promotion-plan/promotion-plan.output-schema.js';
import { onlyAskedActions, planPromotionActions } from '../promotion-plan/promotion-plan.plan.js';
import {
  PROMOTION_PLAN_PROMPT_VERSION,
  promotionPlanPrompt,
} from '../promotion-plan/promotion-plan.prompt.js';
import { buildNotesContext, buildRuleTextContext } from '../rule-drafts/rule-drafts.context.js';
import {
  notesOutputSchema,
  ruleTextOutputSchema,
} from '../rule-drafts/rule-drafts.output-schema.js';
import { planNoteRules, planRuleText } from '../rule-drafts/rule-drafts.plan.js';
import {
  NOTES_PROMPT_VERSION,
  NOTES_SYSTEM,
  RULE_TEXT_PROMPT_VERSION,
  RULE_TEXT_SYSTEM,
} from '../rule-drafts/rule-drafts.prompt.js';
import { buildShiftSuggestionContext } from '../shift-suggestions/shift-suggestions.context.js';
import { shiftSuggestionOutputSchema } from '../shift-suggestions/shift-suggestions.output-schema.js';
import { planShiftSuggestions } from '../shift-suggestions/shift-suggestions.plan.js';
import {
  SHIFT_SUGGESTIONS_PROMPT_VERSION,
  shiftSuggestionsPrompt,
} from '../shift-suggestions/shift-suggestions.prompt.js';
import { buildTaskDraftContext } from '../task-drafts/task-drafts.context.js';
import { taskDraftOutputSchema } from '../task-drafts/task-drafts.output-schema.js';
import { planTaskDrafts } from '../task-drafts/task-drafts.plan.js';
import {
  TASK_DRAFTS_PROMPT_VERSION,
  TASK_DRAFTS_SYSTEM,
} from '../task-drafts/task-drafts.prompt.js';
import { buildTaskSuggestionContext } from '../task-suggestions/task-suggestions.context.js';
import { taskSuggestionOutputSchema } from '../task-suggestions/task-suggestions.output-schema.js';
import { planTaskSuggestions } from '../task-suggestions/task-suggestions.plan.js';
import {
  TASK_SUGGESTIONS_PROMPT_VERSION,
  taskSuggestionsPrompt,
} from '../task-suggestions/task-suggestions.prompt.js';
import { BUDGET_REVIEW_CASES } from './budget-review.fixtures.js';
import { DOCUMENT_REVIEW_CASES } from './document-review.fixtures.js';
import { MILA_CHAT_PROMPT_VERSION } from '../chat/mila-chat.prompt.js';
import { evalCase, showDropped, type EvalCase, type EvalHarness } from './eval-harness.js';
import { MILA_CHAT_CASES } from './mila-chat.fixtures.js';
import { NOTES_CASES, RULE_TEXT_CASES, SHIFT_SUGGESTION_CASES } from './planning.fixtures.js';
import {
  differentPicks,
  FAMILY_DAY,
  preparePromotionCase,
  PROMOTION_PLAN_CASES,
  STUDENT_PARTY,
} from './promotion-plan.fixtures.js';
import { TASK_DRAFT_CASES } from './task-drafts.fixtures.js';
import { TASK_SUGGESTION_CASES } from './task-suggestions.fixtures.js';

/** Every prompt's cases; the harness leaves out the features that weren't asked for. */
export async function runEvalSets(evals: EvalHarness): Promise<void> {
  await taskSuggestions(evals);
  await taskDrafts(evals);
  await promotionPlans(evals);
  await shiftSuggestions(evals);
  await ruleTexts(evals);
  await notes(evals);
  await budgetReviews(evals);
  await documentReviews(evals);
  await evals.runChat('mila_chat', MILA_CHAT_PROMPT_VERSION, MILA_CHAT_CASES);
}

/** Areas without anything in them, for the calls a case doesn't make. */
const NOTHING_READ: DocumentReviewOutput = {
  event: {
    earlierEvents: [],
    description: null,
    location: null,
    expectedAttendance: null,
    buildUpStart: null,
    teardownEnd: null,
    audiences: null,
    audienceDescription: null,
    ages: null,
    region: null,
    entryPrice: null,
    pitch: null,
    promotionBudget: null,
  },
  tasks: { tasks: [] },
  planning: { teams: [] },
  budget: { lines: [], suppliers: [] },
};
const AREA_SCHEMAS = {
  event: eventAreaSchema,
  tasks: tasksAreaSchema,
  planning: planningAreaSchema,
  budget: budgetAreaSchema,
};

const documentReviews = (evals: EvalHarness) =>
  evals.run(
    'document_review',
    DOCUMENT_REVIEW_PROMPT_VERSION,
    DOCUMENT_REVIEW_CASES.map(
      ({
        name,
        area,
        input,
        state,
        earlierEvents,
        checks,
      }): EvalCase<unknown, DocumentReviewPlan> => {
        const { prompts, refs, memberRefs } = buildDocumentReviewContext(input);
        return {
          name,
          checks,
          schema: AREA_SCHEMAS[area],
          system: DOCUMENT_REVIEW_SYSTEM,
          prompt: prompts[area],
          plan: (output) => {
            const event = { ...NOTHING_READ.event, earlierEvents };
            return planDocumentReview({ ...NOTHING_READ, event, [area]: output }, refs, {
              ...state,
              memberRefs,
            });
          },
          show: (plan) => [
            ...plan.proposals.map(
              ({ payload, citations }) =>
                `${JSON.stringify(payload)} ← ${citations.map(({ label }) => label).join('; ')}`,
            ),
            ...plan.notTaken.map(({ title, reason }) => `not taken (${reason}): ${title}`),
            ...showDropped(plan.dropped),
          ],
        };
      },
    ),
  );

const taskSuggestions = (evals: EvalHarness) =>
  evals.run(
    'task_suggestions',
    TASK_SUGGESTIONS_PROMPT_VERSION,
    TASK_SUGGESTION_CASES.map(({ name, input, checks }) => {
      const { prompt, refs } = buildTaskSuggestionContext(input);
      return evalCase({
        name,
        checks,
        schema: taskSuggestionOutputSchema,
        system: taskSuggestionsPrompt(Boolean(input.instruction)).system,
        prompt,
        plan: (output) =>
          planTaskSuggestions(output, refs, {
            eventStartDate: input.event.startDate,
            today: input.today,
            existingTaskTitles: input.currentTasks.map((task) => task.title),
            emptyEventFields: AI_EVENT_FIELDS.filter((field) => input.event[field] === null),
            openQuestionCount: 0,
            openTaskKeys: new Set(),
            existingMemoryContents: input.memories.map((memory) => memory.content),
            // The label's name as its id, so the eval shows which she picked.
            labelIdsByName: new Map((input.labels ?? []).map((name) => [name.toLowerCase(), name])),
          }),
        show: (plan) => [
          `tasks: ${plan.suggestions
            .filter((s) => s.kind === 'task_suggestion')
            .map((s) => {
              const { dueDate, labelIds = [] } = s.payload as {
                dueDate: string | null;
                labelIds?: string[];
              };
              return `${s.title} (${dueDate ?? 'no date'}${labelIds.length ? `, ${labelIds.join('/')}` : ''})`;
            })
            .join(' | ')}`,
          ...showDropped(plan.dropped),
        ],
      });
    }),
  );

const taskDrafts = (evals: EvalHarness) =>
  evals.run(
    'task_drafting',
    TASK_DRAFTS_PROMPT_VERSION,
    TASK_DRAFT_CASES.map(({ name, input, checks }) => {
      const { prompt, memberRefs } = buildTaskDraftContext(input);
      return evalCase({
        name,
        checks,
        schema: taskDraftOutputSchema,
        system: TASK_DRAFTS_SYSTEM,
        prompt,
        plan: (output) =>
          planTaskDrafts(output, memberRefs, {
            existingTaskTitles: input.currentTasks.map((task) => task.title),
          }).tasks,
        show: (tasks) => [`tasks: ${JSON.stringify(tasks)}`],
      });
    }),
  );

async function promotionPlans(evals: EvalHarness): Promise<void> {
  const plans = await evals.run(
    'promotion_plan',
    PROMOTION_PLAN_PROMPT_VERSION,
    PROMOTION_PLAN_CASES.map((testCase) => {
      const { input, state } = preparePromotionCase(testCase);
      const { prompt, refs, catalogRefs } = buildPromotionPlanContext(input);
      return evalCase({
        name: testCase.name,
        checks: testCase.checks.map(({ name, pass }) => ({
          name,
          pass: (plan: Parameters<typeof pass>[0]) => pass(plan, state),
        })),
        schema: promotionPlanOutputSchema,
        system: promotionPlanPrompt(Boolean(input.instruction), testCase.onlyRequest).system,
        prompt,
        plan: (output) => {
          const plan = planPromotionActions(output, refs, catalogRefs, state);
          return testCase.onlyRequest
            ? { ...plan, suggestions: onlyAskedActions(plan.suggestions) }
            : plan;
        },
        show: (plan) => [
          ...plan.suggestions.map(({ title, payload }) => {
            const { catalogKey, weeksBefore, estimatedCostCents } = payload;
            return `- ${title} [${catalogKey ?? 'vorige editie'}] ${weeksBefore} wk · €${estimatedCostCents / 100}`;
          }),
          ...showDropped(plan.dropped),
        ],
      });
    }),
  );
  for (const [model, ofModel] of plans) {
    const students = ofModel.get(STUDENT_PARTY);
    const families = ofModel.get(FAMILY_DAY);
    if (students && families) {
      evals.check(
        model,
        'different catalogue picks for students and families',
        differentPicks(students, families),
      );
    }
  }
}

const shiftSuggestions = (evals: EvalHarness) =>
  evals.run(
    'shift_suggestions',
    SHIFT_SUGGESTIONS_PROMPT_VERSION,
    SHIFT_SUGGESTION_CASES.map(({ name, input, checks }) => {
      const context = buildShiftSuggestionContext(input);
      const { event, currentTeams } = input;
      return evalCase({
        name,
        checks,
        schema: shiftSuggestionOutputSchema,
        system: shiftSuggestionsPrompt(Boolean(input.instruction)).system,
        prompt: context.prompt,
        plan: (output) =>
          planShiftSuggestions(output, context.refs, {
            window: { startsAt: event.windowStartsAt, endsAt: event.windowEndsAt },
            existingTeamNames: currentTeams.map((t) => t.name),
            teamRefs: context.teamRefs,
            shiftRefs: context.shiftRefs,
          }),
        show: (plan) => [
          `cards: ${plan.cards
            .map((card) =>
              'shifts' in card.payload
                ? `${card.title} [${card.payload.shifts.map((s) => `${s.startsAt.slice(11, 16)}Z×${s.capacity}`).join(', ')}]`
                : card.title,
            )
            .join(' | ')}`,
          ...showDropped(plan.dropped),
        ],
      });
    }),
  );

const ruleTexts = (evals: EvalHarness) =>
  evals.run(
    'rule_drafting',
    RULE_TEXT_PROMPT_VERSION,
    RULE_TEXT_CASES.map(({ name, input, checks }) => {
      const context = buildRuleTextContext(input);
      return evalCase({
        name,
        checks,
        schema: ruleTextOutputSchema,
        system: RULE_TEXT_SYSTEM,
        prompt: context.prompt,
        plan: (output) => planRuleText(output, context),
        show: (plan) => [
          `rules: ${JSON.stringify(plan.rules.map((r) => [r.kind, r.person.name, r.other?.name, r.teamName, r.maxShifts, r.time]))} unknown: ${plan.unknownNames.join(', ')}`,
        ],
      });
    }),
  );

const notes = (evals: EvalHarness) =>
  evals.run(
    'allocation',
    NOTES_PROMPT_VERSION,
    NOTES_CASES.map(({ name, input, checks }) => {
      const context = buildNotesContext(input);
      return evalCase({
        name,
        checks,
        schema: notesOutputSchema,
        system: NOTES_SYSTEM,
        prompt: context.prompt,
        plan: (output) =>
          planNoteRules(output, context, {
            existingRuleKeys: new Set(),
            decidedCards: new Map(),
            openKeys: new Set(),
          }),
        show: (plan) => [`cards: ${plan.cards.map((card) => card.title).join(' | ')}`],
      });
    }),
  );

const budgetReviews = (evals: EvalHarness) =>
  evals.run(
    'budget_review',
    BUDGET_REVIEW_PROMPT_VERSION,
    BUDGET_REVIEW_CASES.map(({ name, input, checks, onlyRequest = false }) => {
      const { prompt, refs, records, insight } = buildBudgetReviewContext(input);
      return evalCase({
        name,
        checks,
        schema: budgetReviewOutputSchema,
        system: budgetReviewPrompt(Boolean(input.instruction), onlyRequest).system,
        prompt,
        plan: (output) =>
          planBudgetReview(onlyRequest ? onlyAsked(output) : output, refs, records, insight, {
            existingTitles: input.currentLines.map((line) => line.title),
            request: input.instruction ?? null,
            labelIdsByName: new Map((input.labels ?? []).map((name) => [name.toLowerCase(), name])),
            previousEditionName: input.previousEdition?.name ?? null,
            previousAttendance: input.previousEdition?.actualAttendance ?? null,
            expectedAttendance: input.event.expectedAttendance,
          }),
        show: (plan) => [
          ...plan.lines.map(({ title, payload }) => {
            const { estimate } = payload;
            const amount =
              (estimate ? `${estimate.basis} ${estimate.cents / 100}` : 'no amount') +
              (payload.actualCents ? `, actual ${payload.actualCents / 100}` : '');
            const labels =
              payload.labelIds.length > 0 ? `, labels ${payload.labelIds.join('/')}` : '';
            return `- ${payload.type} ${title} (${payload.origin}, ${amount}${labels})`;
          }),
          `insight: ${plan.insight.title} ${plan.insight.explanation}`,
          ...showDropped(plan.dropped),
        ],
      });
    }),
  );
