import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { MilaAvatar } from './mila-avatar';
import { MilaFailure, type MilaFailureReason } from './mila-failure';

/** What Mila is doing: nothing, working on a request, or her last request failed. */
export type MilaStatus = 'idle' | 'thinking' | 'failed';

/**
 * Mila in one line, for pages where the content itself matters most (the task board): her face,
 * a short message, and her actions. When her last request failed, the detail says why. The message
 * and detail are a live region, so screen readers hear her start, finish or fail. `children` go on
 * a row of their own below (an input to tell her something).
 */
export function MilaBar({
  message,
  detail,
  actions,
  status = 'idle',
  failureReason = null,
  className,
  children,
}: {
  message: ReactNode;
  detail?: ReactNode;
  actions?: ReactNode;
  status?: MilaStatus;
  /** Why she failed, while `status` is. */
  failureReason?: MilaFailureReason | null;
  className?: string;
  children?: ReactNode;
}) {
  const failed = status === 'failed';
  return (
    <section
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-card border border-mila-tint-strong/60 bg-mila-tint px-4 py-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <MilaAvatar size="sm" thinking={status === 'thinking'} />
        {/* A live status region; <output> only holds phrasing content, hence the spans. */}
        <output aria-atomic className="flex min-w-0 flex-col">
          <span className="text-sm font-bold text-mila-ink">{message}</span>
          {(failed || detail) && (
            <span
              className={cn(
                'text-xs',
                failed ? 'font-semibold text-status-bad' : 'text-mila-ink/75',
              )}
            >
              {failed ? <MilaFailure reason={failureReason} /> : detail}
            </span>
          )}
        </output>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {children && <div className="w-full">{children}</div>}
    </section>
  );
}
