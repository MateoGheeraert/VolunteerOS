import { describe, expect, it } from 'vitest';
import { withoutMila, type EventOverview } from '@/features/overview/overview-types';

describe('the overview without Mila', () => {
  it('has none of her hints, work or proposals', () => {
    const overview = {
      mila: { enabled: true, hints: [{ key: 'tasks.review' }], findingTasks: true },
      tasks: { total: 3 },
    } as unknown as EventOverview;
    const without = withoutMila(overview);
    expect(without.mila.enabled).toBe(false);
    expect(without.mila.hints).toEqual([]);
    expect(without.tasks).toEqual({ total: 3 });
    expect(overview.mila.enabled).toBe(true);
  });
});
