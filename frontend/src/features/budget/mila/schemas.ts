import type { AcceptBudgetLines, AiSuggestion, Label } from '@/api/generated/types.gen';
import type { PickableSupplier } from '@/features/suppliers/supplier-picker';
import { centsToInput } from '@/lib/money';
import type { BudgetEntryFormValues } from '../schemas';

/** Mila's proposals on the budget page: lines to add and her insight in the numbers. */
export type BudgetLineSuggestion = Extract<AiSuggestion, { kind: 'budget_line' }>;
export type BudgetInsightSuggestion = Extract<AiSuggestion, { kind: 'budget_insight' }>;

/** Her proposed lines and insight among the event's suggestions. */
export function budgetProposals(suggestions: AiSuggestion[]) {
  return {
    lines: suggestions.filter((s): s is BudgetLineSuggestion => s.kind === 'budget_line'),
    insight:
      suggestions.find((s): s is BudgetInsightSuggestion => s.kind === 'budget_insight') ?? null,
  };
}

/** What her line on the budget page says: her work, else her lines, else what she offers. */
export function budgetBarMessage({
  thinking,
  count,
  entryCount,
}: {
  thinking: boolean;
  count: number;
  entryCount: number;
}) {
  if (thinking) return 'thinking';
  if (count > 0) return 'lines';
  return entryCount === 0 ? 'idleEmpty' : 'idle';
}

/**
 * The suppliers (not archived) and tasks that can still be picked now. Mila's line may name ones
 * archived or deleted since the review; those are left out rather than refused on save.
 */
export interface PickableNow {
  supplierIds: ReadonlySet<string>;
  taskIds: ReadonlySet<string>;
}

/** What can be picked now: suppliers not archived, and the event's tasks. */
export const pickableNow = (
  suppliers: PickableSupplier[],
  tasks: { id: string }[],
): PickableNow => ({
  supplierIds: new Set(suppliers.filter((s) => !s.archived).map((s) => s.id)),
  taskIds: new Set(tasks.map((task) => task.id)),
});

const stillPickable = (id: string | undefined, ids: ReadonlySet<string> | undefined) =>
  id && (!ids || ids.has(id)) ? id : null;

/**
 * The budget line form, filled in with Mila's line: her estimate, the actual amount only when the
 * organizer wrote it in their request, the labels that still exist, the supplier and the task.
 */
export const budgetLineToForm = (
  suggestion: BudgetLineSuggestion,
  labels: Pick<Label, 'id'>[],
  pickable?: PickableNow,
): BudgetEntryFormValues => {
  const { payload } = suggestion;
  const existing = new Set(labels.map((label) => label.id));
  return {
    type: payload.type,
    title: payload.title,
    estimated: centsToInput(payload.estimate?.cents ?? null),
    actual: centsToInput(payload.actualCents ?? null),
    notes: '',
    taskId: stillPickable(payload.task?.id, pickable?.taskIds) ?? '',
    supplierId: stillPickable(payload.supplier?.id, pickable?.supplierIds) ?? '',
    labelIds: payload.labelIds.filter((id) => existing.has(id)),
  };
};

export type AcceptBudgetLineAsIs = AcceptBudgetLines['items'][number];

/** A line with an amount, as proposed; null for one without (it goes through the form). */
export function budgetLineAsIsItem(
  suggestion: BudgetLineSuggestion,
  labels: Pick<Label, 'id'>[],
  pickable?: PickableNow,
): AcceptBudgetLineAsIs | null {
  const { payload } = suggestion;
  const estimatedCents = payload.estimate?.cents ?? null;
  const actualCents = payload.actualCents ?? null;
  if (estimatedCents === null && actualCents === null) return null;
  const existing = new Set(labels.map((label) => label.id));
  return {
    suggestionId: suggestion.id,
    entry: {
      type: payload.type,
      title: payload.title,
      estimatedCents,
      actualCents,
      labelIds: payload.labelIds.filter((id) => existing.has(id)),
      supplierId: stillPickable(payload.supplier?.id, pickable?.supplierIds),
      taskId: stillPickable(payload.task?.id, pickable?.taskIds),
    },
  };
}
