import { describe, expect, it } from 'vitest';
import type { AiRun } from '@/api/generated/types.gen';
import { milaRunStatus } from '@/features/ai/mila-run';

const run = (
  feature: AiRun['feature'],
  status: AiRun['status'],
  createdAt: string,
  failureReason: AiRun['failureReason'] = status === 'failed' ? 'failed' : null,
  trigger: AiRun['trigger'] = 'on_demand',
) => ({ feature, status, createdAt, failureReason, trigger });

describe("Mila's run status", () => {
  it('is idle without runs', () => {
    expect(milaRunStatus([])).toEqual({
      status: 'idle',
      failureReason: null,
    });
  });

  it('is thinking while any run is queued or running', () => {
    const allocating = run('allocation', 'running', '2026-11-25T10:00:00Z');
    expect(
      milaRunStatus([run('shift_suggestions', 'failed', '2026-11-25T11:00:00Z'), allocating]),
    ).toEqual({ status: 'thinking', failureReason: null });
    expect(milaRunStatus([run('budget_review', 'queued', '2026-11-25T10:00:00Z')]).status).toBe(
      'thinking',
    );
  });

  it('is failed only when the latest run failed', () => {
    const failed = run('shift_suggestions', 'failed', '2026-11-25T11:00:00Z');
    expect(milaRunStatus([run('allocation', 'succeeded', '2026-11-25T10:00:00Z'), failed])).toEqual(
      { status: 'failed', failureReason: 'failed' },
    );
  });

  it('says why the latest run failed, and nothing once it is no longer the latest', () => {
    const capped = run('allocation', 'failed', '2026-11-25T10:00:00Z', 'cap_reached');
    expect(milaRunStatus([capped]).failureReason).toBe('cap_reached');
    expect(
      milaRunStatus([capped, run('allocation', 'succeeded', '2026-11-25T11:00:00Z')]).failureReason,
    ).toBeNull();
  });

  it('keeps quiet about a run nobody asked for that the cap stopped: asking may still work', () => {
    const capped = (trigger: AiRun['trigger']) =>
      run('task_suggestions', 'failed', '2026-11-25T10:00:00Z', 'cap_reached', trigger);
    expect(milaRunStatus([capped('event_created')]).status).toBe('idle');
    expect(milaRunStatus([capped('question_answered')]).status).toBe('idle');
    expect(milaRunStatus([capped('on_demand')]).status).toBe('failed');
  });

  it('forgets an older failure once a later run succeeded', () => {
    expect(
      milaRunStatus([
        run('shift_suggestions', 'failed', '2026-11-25T10:00:00Z'),
        run('allocation', 'succeeded', '2026-11-25T11:00:00Z'),
      ]).status,
    ).toBe('idle');
  });

  it('looks only at the features asked for', () => {
    const runs = [
      run('task_suggestions', 'running', '2026-11-25T10:00:00Z'),
      run('budget_review', 'succeeded', '2026-11-25T09:00:00Z'),
    ];
    expect(milaRunStatus(runs, ['budget_review']).status).toBe('idle');
    expect(milaRunStatus(runs, ['task_suggestions']).status).toBe('thinking');
  });
});
