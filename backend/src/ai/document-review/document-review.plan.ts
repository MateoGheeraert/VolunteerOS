import type { SourceRef } from './document-review.context.js';
import type { DocumentReviewOutput } from './document-review.output-schema.js';
import { planBudgetArea } from './plan-budget.js';
import { planEventArea } from './plan-event.js';
import { calendarOf, type NotTaken, type PlannedProposal, type PlanState } from './plan-shared.js';
import { planTasksArea } from './plan-tasks.js';
import { planPlanningArea } from './plan-teams.js';

/** More than this is no longer something to choose from. */
export const MAX_DOCUMENT_PROPOSALS = 100;

export interface DocumentReviewPlan {
  proposals: PlannedProposal[];
  notTaken: NotTaken[];
  /** How many proposals fell off at the limit. */
  leftOut: number;
  /** What had no source: for the log, never shown. */
  dropped: string[];
}

/**
 * Turns what the model read into proposals the organizer can choose from (docs/info.md §7.12).
 * Uncited items are dropped; what can't be added is kept with its reason. Pure.
 */
export function planDocumentReview(
  output: DocumentReviewOutput,
  refs: ReadonlyMap<string, SourceRef>,
  state: PlanState,
): DocumentReviewPlan {
  const calendar = calendarOf(state, output.event.earlierEvents, refs);
  const event = planEventArea(output.event, refs, state, calendar);
  const tasks = planTasksArea(output.tasks, refs, state, calendar);
  const planning = planPlanningArea(output.planning, refs, state, calendar, event.window);
  const budget = planBudgetArea(output.budget, refs, state);

  const areas = [event.proposals, tasks.proposals, planning.proposals, budget.proposals];
  const { kept, leftOut } = withinLimit(areas, MAX_DOCUMENT_PROPOSALS);
  return {
    proposals: kept,
    notTaken: [...event.notTaken, ...tasks.notTaken, ...planning.notTaken, ...budget.notTaken],
    leftOut,
    dropped: [...tasks.dropped, ...planning.dropped, ...budget.dropped],
  };
}

/** The last ones of the longest area go first, so one long list doesn't push out the others. */
function withinLimit(
  areas: PlannedProposal[][],
  max: number,
): { kept: PlannedProposal[]; leftOut: number } {
  const counts = areas.map((area) => area.length);
  let leftOut = 0;
  for (let total = counts.reduce((sum, count) => sum + count, 0); total > max; total--) {
    counts[counts.indexOf(Math.max(...counts))]!--;
    leftOut++;
  }
  return { kept: areas.flatMap((area, index) => area.slice(0, counts[index])), leftOut };
}
