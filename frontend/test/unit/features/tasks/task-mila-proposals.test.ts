import { describe, expect, it } from 'vitest';
import { asIsItem, suggestionToTaskForm, type TaskSuggestion } from '@/features/tasks/mila/schemas';

const BAR = '11111111-1111-4111-8111-111111111111';
const GONE = '22222222-2222-4222-8222-222222222222';

const suggestion = (payload: Partial<TaskSuggestion['payload']> = {}): TaskSuggestion => ({
  id: 'b5b1c1d0-0000-4000-8000-000000000001',
  eventId: 'b5b1c1d0-0000-4000-8000-000000000002',
  kind: 'task_suggestion',
  status: 'pending',
  title: 'Tent huren',
  explanation: 'Je vroeg erom.',
  citations: [],
  answer: null,
  createdAt: '2026-12-09T10:00:00.000Z',
  seenAt: null,
  payload: {
    title: 'Tent huren',
    description: null,
    priority: 'high',
    dueDate: '2026-12-10',
    labelIds: [BAR, GONE],
    ...payload,
  },
});

describe("Mila's tasks with labels", () => {
  it('are added with the labels the event still has, and their due date', () => {
    expect(asIsItem(suggestion(), [{ id: BAR }])).toEqual({
      suggestionId: 'b5b1c1d0-0000-4000-8000-000000000001',
      task: {
        title: 'Tent huren',
        description: null,
        priority: 'high',
        dueDate: '2026-12-10',
        labelIds: [BAR],
      },
    });
  });

  it('fill in the form with those labels', () => {
    expect(suggestionToTaskForm(suggestion(), [{ id: BAR }])).toMatchObject({
      dueDate: '2026-12-10',
      labelIds: [BAR],
    });
  });

  it('proposed before labels existed have none', () => {
    expect(asIsItem(suggestion({ labelIds: undefined }), [{ id: BAR }]).task.labelIds).toEqual([]);
  });
});
