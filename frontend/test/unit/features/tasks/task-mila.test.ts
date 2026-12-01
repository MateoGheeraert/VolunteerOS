import { describe, expect, it } from 'vitest';
import type { AiSuggestion } from '@/api/generated/types.gen';
import { taskProposals } from '@/features/tasks/mila/proposals';
import { isFiltered, NO_FILTERS } from '@/features/tasks/task-rules';

const suggestion = (id: string, kind: AiSuggestion['kind']) =>
  ({ id, kind, seenAt: null }) as unknown as AiSuggestion;

describe("Mila's proposals on the task page", () => {
  const all = [
    suggestion('t1', 'task_suggestion'),
    suggestion('q1', 'question'),
    suggestion('b1', 'budget_line'),
    suggestion('u1', 'update_event'),
    suggestion('t2', 'task_suggestion'),
  ];

  it('are her tasks, questions and event fields, and nothing of other pages', () => {
    const { tasks, questions, updates } = taskProposals(all);
    expect(tasks.map((s) => s.id)).toEqual(['t1', 't2']);
    expect(questions.map((s) => s.id)).toEqual(['q1']);
    expect(updates.map((s) => s.id)).toEqual(['u1']);
  });

  it('count as on screen, but the tasks only while the filters show them', () => {
    const proposals = taskProposals(all);
    expect(proposals.onScreen(true).map((s) => s.id)).toEqual(['q1', 'u1', 't1', 't2']);
    expect(proposals.onScreen(false).map((s) => s.id)).toEqual(['q1', 'u1']);
  });
});

describe('whether the task page is filtered', () => {
  it('is not without filters', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
  });

  it('is with any of them', () => {
    expect(isFiltered({ ...NO_FILTERS, scope: 'mine' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, status: 'done' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, assignee: 'unassigned' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, priority: 'high' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, labelId: 'bar' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, withRequests: true })).toBe(true);
  });
});
