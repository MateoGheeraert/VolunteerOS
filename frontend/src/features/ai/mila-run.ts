import type { AiRun } from '@/api/generated/types.gen';
import type { MilaStatus } from '@/components/mila/mila-bar';

type Run = Pick<AiRun, 'feature' | 'trigger' | 'status' | 'failureReason' | 'createdAt'>;

/**
 * What Mila is doing, from any run list (the event's runs, narrowed to `features`, or the promotion
 * plan's one run), as her bar shows it: thinking while one is queued or running, failed (and why)
 * when the latest one failed, otherwise idle. An older failure is forgotten once a later run of
 * another feature finished, so the bar does not keep saying something went wrong. Runs nobody asked
 * for stop before the month's budget is used up, so that says nothing about asking her now.
 */
export function milaRunStatus(
  runs: readonly Run[],
  features?: readonly AiRun['feature'][],
): { status: MilaStatus; failureReason: AiRun['failureReason'] } {
  const relevant = features ? runs.filter((run) => features.includes(run.feature)) : runs;
  if (relevant.some((run) => run.status === 'queued' || run.status === 'running')) {
    return { status: 'thinking', failureReason: null };
  }
  const latest = relevant.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const stoppedEarly = latest?.failureReason === 'cap_reached' && latest.trigger !== 'on_demand';
  return latest?.status === 'failed' && !stoppedEarly
    ? { status: 'failed', failureReason: latest.failureReason }
    : { status: 'idle', failureReason: null };
}
