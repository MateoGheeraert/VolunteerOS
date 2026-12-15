import { addDays } from '../../common/brussels-time.js';
import type {
  AiEventField,
  Citation,
  QuestionPayload,
  TaskSuggestionPayload,
  UpdateEventPayload,
} from '../ai.types.js';
import { normalizeEventFieldValue } from '../event-fields.js';
import { cleanRef, resolveCites } from '../shared/cites.js';
import { labelIdsFor } from '../shared/event-labels.js';
import { normalizeText } from '../shared/text.js';
import type { TaskSuggestionOutput } from './task-suggestions.output-schema.js';

/** What the planner needs to know about the event right now. Dates are Brussels calendar days. */
export interface PlanState {
  eventStartDate: string;
  today: string;
  existingTaskTitles: string[];
  emptyEventFields: AiEventField[];
  openQuestionCount: number;
  /** Dedup keys of the task suggestions that stay open next to the new ones. */
  openTaskKeys: ReadonlySet<string>;
  existingMemoryContents: string[];
  /** This event's labels: lower-cased name → id. */
  labelIdsByName?: ReadonlyMap<string, string>;
}

export interface PlannedSuggestion {
  kind: 'task_suggestion' | 'question' | 'update_event';
  dedupKey: string;
  title: string;
  explanation: string;
  payload: unknown;
  citations: Citation[];
}

/** An output item the planner left out, and why: logged as an evaluation signal. */
export interface DroppedItem {
  kind: PlannedSuggestion['kind'] | 'memory';
  title: string;
  reason: 'unbacked' | 'exists' | 'duplicate' | 'field_filled' | 'too_many' | 'invalid_value';
}

export interface PlannedMemory {
  content: string;
  scope: 'event' | 'organization';
  confidence: 'low' | 'medium' | 'high';
  citations: Citation[];
}

export interface Plan {
  suggestions: PlannedSuggestion[];
  memories: PlannedMemory[];
  dropped: DroppedItem[];
}

/** Turns a model's output into the suggestions to save, applying every rule the model may miss. */
export function planTaskSuggestions(
  output: TaskSuggestionOutput,
  refs: ReadonlyMap<string, Citation>,
  state: PlanState,
): Plan {
  const suggestions: PlannedSuggestion[] = [];
  const dropped: DroppedItem[] = [];
  const existingTasks = new Set(state.existingTaskTitles.map(normalizeText));
  const seen = new Set<string>();
  let openTasks = state.openTaskKeys.size;
  for (const task of output.tasks) {
    const key = `task:${normalizeText(task.title)}`;
    const citations = resolveCites(task.cites, refs);
    let reason: DroppedItem['reason'] | null = null;
    if (!task.title.trim()) reason = 'invalid_value';
    else if (!citations) reason = 'unbacked';
    else if (existingTasks.has(normalizeText(task.title))) reason = 'exists';
    else if (seen.has(key)) reason = 'duplicate';
    else if (!state.openTaskKeys.has(key) && openTasks >= MAX_OPEN_TASKS) reason = 'too_many';
    if (reason || !citations) {
      dropped.push({ kind: 'task_suggestion', title: task.title, reason: reason ?? 'unbacked' });
      continue;
    }
    seen.add(key);
    if (!state.openTaskKeys.has(key)) openTasks++;
    // The date the organizer named ("tegen morgen") on a task they asked for, else counted back.
    const named = namedDueDate(task, state.today);
    const dueDate =
      named ??
      (task.daysBeforeEvent === null ? null : addDays(state.eventStartDate, -task.daysBeforeEvent));
    // Within the payload schema's limits: one over-long row would make every read fail.
    const payload: TaskSuggestionPayload = {
      title: task.title.trim().slice(0, 200),
      description: task.description?.trim().slice(0, 2000) || null,
      priority: task.priority,
      dueDate: dueDate !== null && dueDate >= state.today ? dueDate : null,
      labelIds: labelIdsFor(task.labels, state.labelIdsByName ?? new Map()),
    };
    suggestions.push({
      kind: 'task_suggestion',
      dedupKey: key,
      title: payload.title,
      explanation: task.reason,
      payload,
      citations,
    });
  }

  const emptyFields = new Set(state.emptyEventFields);
  let openQuestions = state.openQuestionCount;
  for (const item of output.questions) {
    const title = item.question.trim();
    const key = item.eventField
      ? `question:field:${item.eventField}`
      : `question:${normalizeText(item.question)}`;
    let reason: DroppedItem['reason'] | null = null;
    if (!title) reason = 'invalid_value';
    else if (item.eventField && !emptyFields.has(item.eventField)) reason = 'field_filled';
    else if (seen.has(key)) reason = 'duplicate';
    else if (openQuestions >= MAX_OPEN_QUESTIONS) reason = 'too_many';
    if (reason) {
      dropped.push({ kind: 'question', title, reason });
      continue;
    }
    seen.add(key);
    openQuestions++;
    const payload: QuestionPayload = {
      options: item.options
        .map((option) => option.trim())
        .filter((option) => option.length > 0 && option.length <= 100)
        .slice(0, 6),
      eventField: item.eventField,
    };
    suggestions.push({
      kind: 'question',
      dedupKey: key,
      title,
      explanation: item.reason,
      payload,
      citations: [],
    });
  }

  for (const item of output.eventUpdates) {
    const key = `field:${item.field}`;
    const citations = resolveCites(item.cites, refs);
    const value = normalizeEventFieldValue(item.field, item.value);
    let reason: DroppedItem['reason'] | null = null;
    if (!emptyFields.has(item.field)) reason = 'field_filled';
    else if (!citations) reason = 'unbacked';
    else if (value === null) reason = 'invalid_value';
    else if (seen.has(key)) reason = 'duplicate';
    if (reason || !citations || value === null) {
      dropped.push({ kind: 'update_event', title: item.value, reason: reason ?? 'unbacked' });
      continue;
    }
    seen.add(key);
    const payload: UpdateEventPayload = { field: item.field, value };
    suggestions.push({
      kind: 'update_event',
      dedupKey: key,
      title: value,
      explanation: item.reason,
      payload,
      citations,
    });
  }

  const memories: PlannedMemory[] = [];
  const knownFacts = new Set(state.existingMemoryContents.map(normalizeText));
  for (const item of output.memories) {
    const fact = normalizeText(item.content);
    const citations = resolveCites(item.cites, refs);
    let reason: DroppedItem['reason'] | null = null;
    if (!citations) reason = 'unbacked';
    else if (knownFacts.has(fact)) reason = 'exists';
    else if (memories.length >= MAX_NEW_MEMORIES) reason = 'too_many';
    if (reason || !citations) {
      dropped.push({ kind: 'memory', title: item.content, reason: reason ?? 'unbacked' });
      continue;
    }
    knownFacts.add(fact);
    memories.push({
      content: item.content.trim(),
      scope: item.scope,
      confidence: item.confidence,
      citations,
    });
  }

  return { suggestions, memories, dropped };
}

/**
 * The pending cards whose cause went away: the task was created by hand, or the field they ask
 * about or fill in got a value. Questions without a field never go stale by themselves.
 */
export function staleSuggestionKeys(
  pendingKeys: string[],
  state: Pick<PlanState, 'existingTaskTitles' | 'emptyEventFields'>,
): string[] {
  const existingTasks = new Set(
    state.existingTaskTitles.map((title) => `task:${normalizeText(title)}`),
  );
  const emptyFields = new Set<string>(state.emptyEventFields);
  return pendingKeys.filter((key) => {
    if (key.startsWith('task:')) return existingTasks.has(key);
    const field = /^(?:field|question:field):(.+)$/.exec(key)?.[1];
    return field !== undefined && !emptyFields.has(field);
  });
}

/**
 * Task suggestions open at once, new and earlier ones together: they can always be accepted in one
 * request.
 */
export const MAX_OPEN_TASKS = 50;

/** New memories one run may write, so a chatty model can't flood them. */
export const MAX_NEW_MEMORIES = 5;

/** Questions are for filling gaps, not an interview: never more than this many open at once. */
export const MAX_OPEN_QUESTIONS = 3;

/**
 * The exact due date the organizer named for a task they asked for: only on a task citing the
 * request, a real calendar day, and not in the past. Null otherwise.
 */
export function namedDueDate(
  task: Pick<TaskSuggestionOutput['tasks'][number], 'dueDate' | 'cites'>,
  today: string,
): string | null {
  const { dueDate } = task;
  if (!dueDate || !task.cites.some((ref) => cleanRef(ref) === 'R')) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
  const parsed = new Date(`${dueDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dueDate) return null;
  return dueDate >= today ? dueDate : null;
}
