import type {
  BudgetInsightPayload,
  BudgetLineEstimate,
  BudgetLinePayload,
  Citation,
} from '../ai.types.js';
import { MAX_BUDGET_CENTS } from '../../db/schema/budget.js';
import { amountsIn } from '../shared/amounts.js';
import { cleanRef, cleanRefs, resolveCites } from '../shared/cites.js';
import { labelIdsFor } from '../shared/event-labels.js';
import { normalizeText } from '../shared/text.js';
import { coversItem } from './budget-checklist.js';
import type { BudgetReviewRecords } from './budget-review.context.js';
import { richtprijsEstimate, scaleFromPrevious } from './budget-review.math.js';
import type { BudgetReviewOutput } from './budget-review.output-schema.js';

/** What the planner needs to know about the event right now. */
export interface BudgetPlanState {
  /** Titles of the current budget lines. */
  existingTitles: string[];
  /** What the organizer asked (`aiRun.instruction`): the only place amounts they wrote come from. */
  request?: string | null;
  /** This event's labels: lower-cased name → id. */
  labelIdsByName: ReadonlyMap<string, string>;
  previousEditionName: string | null;
  /** The previous edition's actual visitors. */
  previousAttendance: number | null;
  expectedAttendance: number | null;
}

export interface PlannedBudgetLine {
  kind: 'budget_line';
  dedupKey: string;
  title: string;
  explanation: string;
  payload: BudgetLinePayload;
  citations: Citation[];
}

export interface PlannedBudgetInsight {
  kind: 'budget_insight';
  dedupKey: typeof INSIGHT_KEY;
  title: string;
  explanation: string;
  payload: BudgetInsightPayload;
  citations: Citation[];
}

/**
 * An output item the planner left out or changed, and why: logged as an evaluation signal.
 * `amount_unbacked`: the line was kept, without the amount its basis couldn't back.
 */
export interface BudgetDroppedItem {
  title: string;
  reason: 'unbacked' | 'exists' | 'duplicate' | 'too_many' | 'amount_unbacked';
}

export interface BudgetPlan {
  lines: PlannedBudgetLine[];
  insight: PlannedBudgetInsight;
  dropped: BudgetDroppedItem[];
}

/** Lines one review may propose. */
export const MAX_BUDGET_LINES = 15;

/** The insight's key: one per event, replaced by every run. */
export const INSIGHT_KEY = 'budget_insight';

export const budgetLineKey = (title: string) => `budget_line:${normalizeText(title)}`;

/**
 * Turns a model's output into the suggestions to save, applying every rule the model may miss:
 * - The model's verdicts become lines: a previous-edition line no current line covers (and still
 *   needed), and a checklist item that applies and nothing covers. Then its own lines (task costs,
 *   typical lines). In that order, so the most solid lines come first.
 * - Every line cites records that were sent; otherwise it is dropped.
 * - Lines already in the budget (by title, or continuing a previous line whose title is in the
 *   budget) and duplicates are dropped.
 * - Amounts are computed here from the line's basis: a previous-edition line's actual amount
 *   (scaled by visitors when it grows with them) or a checklist item's richtprijs. A basis that
 *   is missing, unknown or doesn't fit leaves the line without an amount.
 * - Amounts the organizer wrote in their request beat that, on a line citing it, and only when
 *   they really stand in their words. That is the only actual amount a line ever gets.
 */
export function planBudgetReview(
  output: BudgetReviewOutput,
  refs: ReadonlyMap<string, Citation>,
  records: BudgetReviewRecords,
  insight: BudgetInsightPayload,
  state: BudgetPlanState,
): BudgetPlan {
  const lines: PlannedBudgetLine[] = [];
  const dropped: BudgetDroppedItem[] = [];
  const existing = new Set(state.existingTitles.map(normalizeText));
  const seen = new Set<string>();
  const usedBases = new Set<string>();

  for (const item of [...fromVerdicts(output, records), ...output.lines]) {
    const title = item.title.trim().slice(0, 200);
    const key = budgetLineKey(title);
    const citations = resolveCites(item.cites, refs);
    const amountRef = item.amountRef ? cleanRef(item.amountRef) : null;
    const previous = amountRef ? records.previousLines.get(amountRef) : undefined;
    const checklist = amountRef ? records.checklist.get(amountRef) : undefined;

    let reason: BudgetDroppedItem['reason'] | null = null;
    if (!citations || title.length === 0) reason = 'unbacked';
    else if (existing.has(normalizeText(title))) reason = 'exists';
    else if (previous && existing.has(normalizeText(previous.title))) reason = 'exists';
    // A checklist cost already in the budget, or already proposed, under another name.
    else if (checklist && state.existingTitles.some((t) => coversItem(t, checklist))) {
      reason = 'exists';
    } else if (checklist && lines.some((l) => coversItem(l.title, checklist))) {
      reason = 'duplicate';
    } else if (seen.has(key) || (amountRef && usedBases.has(amountRef))) {
      reason = 'duplicate';
    } else if (lines.length >= MAX_BUDGET_LINES) reason = 'too_many';
    if (reason || !citations) {
      dropped.push({ title: item.title, reason: reason ?? 'unbacked' });
      continue;
    }
    seen.add(key);

    let estimate: BudgetLineEstimate | null = null;
    if (previous && previous.type === item.type && previous.actualCents !== null) {
      const { cents, scaled } = scaleFromPrevious(
        { ...previous, actualCents: previous.actualCents },
        state.previousAttendance,
        state.expectedAttendance,
      );
      estimate = {
        basis: 'previous_edition',
        cents,
        source: {
          eventName: state.previousEditionName ?? '',
          title: previous.title,
          actualCents: previous.actualCents,
          attendance: state.previousAttendance,
        },
        targetAttendance: scaled ? state.expectedAttendance : null,
        scaled,
      };
    } else if (checklist && item.type === 'expense') {
      estimate = {
        basis: 'richtprijs',
        cents: richtprijsEstimate(checklist.minCents, checklist.maxCents),
        checklistKey: checklist.key,
        minCents: checklist.minCents,
        maxCents: checklist.maxCents,
      };
    } else if (amountRef) {
      dropped.push({ title: item.title, reason: 'amount_unbacked' });
    }
    if (estimate && amountRef) {
      usedBases.add(amountRef);
      const basis = refs.get(amountRef);
      if (basis && !citations.some((c) => c.type === basis.type && c.id === basis.id)) {
        citations.push(basis);
      }
    }

    const taskRecord = item.taskRef ? (records.tasks.get(cleanRef(item.taskRef)) ?? null) : null;
    // A task that already has a budget line has its cost: never a second line for it.
    if (taskRecord?.hasBudgetLine) {
      dropped.push({ title: item.title, reason: 'exists' });
      continue;
    }
    const task = taskRecord ? { id: taskRecord.id, title: taskRecord.title } : null;
    const basisLine = estimate?.basis === 'previous_edition' ? previous : undefined;
    // Last year's line's labels and the ones the model picked, if this event has them.
    const labelIds = labelIdsFor(
      [...(basisLine?.labels ?? []), ...item.labels],
      state.labelIdsByName,
    );
    const supplier =
      basisLine?.supplier && !basisLine.supplier.archived
        ? { id: basisLine.supplier.id, name: basisLine.supplier.name }
        : null;

    // What the organizer wrote beats the records; last year's labels and supplier stay.
    const written = fromRequest(item, state.request);
    if (written.estimatedCents !== null) {
      estimate = { basis: 'request', cents: written.estimatedCents };
    }

    const payload: BudgetLinePayload = {
      type: item.type,
      title,
      origin: originOf(estimate, task !== null, cleanRefs(item.cites)),
      estimate,
      labelIds,
      supplier,
      task,
      actualCents: written.actualCents,
    };
    lines.push({
      kind: 'budget_line',
      dedupKey: key,
      title,
      explanation: item.reason.trim().slice(0, 2000),
      payload,
      citations,
    });
  }

  const insightCitations = ['E', 'P'].flatMap((ref) => {
    const citation = refs.get(ref);
    return citation ? [citation] : [];
  });
  return {
    lines,
    insight: {
      kind: 'budget_insight',
      dedupKey: INSIGHT_KEY,
      title: output.insight.headline.trim().slice(0, 200) || '…',
      explanation: output.insight.explanation.trim().slice(0, 2000),
      payload: insight,
      citations: insightCitations,
    },
    dropped,
  };
}

type OutputLine = BudgetReviewOutput['lines'][number];

/**
 * The lines the model's verdicts call for. A verdict on a reference that isn't a previous-edition
 * line or checklist item is ignored. Whatever the model says is covered stays out, so a doubtful
 * match never proposes the same cost twice.
 */
function fromVerdicts(output: BudgetReviewOutput, records: BudgetReviewRecords): OutputLine[] {
  const lines: OutputLine[] = [];
  for (const verdict of output.previousLines) {
    const ref = cleanRef(verdict.ref);
    const previous = records.previousLines.get(ref);
    if (!previous || !verdict.stillNeeded || verdict.coveredBy !== null) continue;
    lines.push({
      type: previous.type,
      title: verdict.title.trim() || previous.title,
      origin: 'previous_edition',
      amountRef: ref,
      taskRef: null,
      estimatedEuros: null,
      actualEuros: null,
      reason: verdict.reason,
      cites: [ref],
      labels: verdict.labels,
    });
  }
  for (const verdict of output.checklist) {
    const ref = cleanRef(verdict.ref);
    if (!records.checklist.has(ref) || !verdict.applies || verdict.coveredBy !== null) {
      continue;
    }
    lines.push({
      type: 'expense',
      title: verdict.title.trim() || records.checklist.get(ref)!.title,
      origin: 'checklist',
      amountRef: ref,
      taskRef: null,
      estimatedEuros: null,
      actualEuros: null,
      reason: verdict.reason,
      cites: [ref, 'E'],
      labels: verdict.labels,
    });
  }
  return lines;
}

/**
 * Why the line is proposed, from what backs it rather than the model's word: the previous
 * edition's line it continues, a task, a previous-edition line it cites, a checklist item's
 * richtprijs, or else typical for the event.
 */
function originOf(
  estimate: BudgetLineEstimate | null,
  hasTask: boolean,
  cites: string[],
): BudgetLinePayload['origin'] {
  if (estimate?.basis === 'previous_edition') return 'previous_edition';
  if (hasTask) return 'task';
  if (cites.some((ref) => /^P\d+$/.test(ref))) return 'previous_edition';
  if (cites.includes('R')) return 'request';
  return estimate?.basis === 'richtprijs' ? 'checklist' : 'typical';
}

/**
 * A review asked for "only what was asked" (`aiRun.onlyRequest`): only the lines that cite the
 * request, none from the verdicts, which cite nothing. Then planned as any review, so amounts and
 * the checks on them stay the server's.
 */
export const onlyAsked = (output: BudgetReviewOutput): BudgetReviewOutput => ({
  ...output,
  previousLines: [],
  checklist: [],
  lines: output.lines.filter((line) => line.cites.some((ref) => cleanRef(ref) === 'R')),
});

/**
 * The amounts the organizer wrote for a line they asked for, in cents: each only when the line
 * cites the request and the amount stands in it ("geraamd 8500, werkelijk 9.300"); else null.
 */
export function fromRequest(
  item: Pick<OutputLine, 'cites' | 'estimatedEuros' | 'actualEuros'>,
  request: string | null | undefined,
): { estimatedCents: number | null; actualCents: number | null } {
  if (!request || !item.cites.some((ref) => cleanRef(ref) === 'R')) {
    return { estimatedCents: null, actualCents: null };
  }
  const written = amountsIn(request);
  const found = (euros: number | null) => {
    if (euros === null) return null;
    const cents = Math.round(euros * 100);
    return cents > 0 && cents <= MAX_BUDGET_CENTS && written.has(cents) ? cents : null;
  };
  return { estimatedCents: found(item.estimatedEuros), actualCents: found(item.actualEuros) };
}
