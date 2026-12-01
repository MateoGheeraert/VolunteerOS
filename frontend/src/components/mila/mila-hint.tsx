'use client';

import { ChevronUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { MilaAvatar } from './mila-avatar';
import { MilaBar, type MilaStatus } from './mila-bar';

/**
 * Mila offering something where it isn't her page (a card on the overview): a small chip that
 * opens into her bar, with what she offers and her buttons, and folds back into the chip. Open
 * from the start where she should stand out (`defaultExpanded`).
 */
export function MilaHint({
  chip,
  title,
  body,
  actions,
  status = 'idle',
  defaultExpanded = false,
}: {
  /** The folded hint, in a few words. */
  chip: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  actions?: ReactNode;
  status?: MilaStatus;
  defaultExpanded?: boolean;
}) {
  const t = useTranslations('mila.common');
  const id = useId();
  const [expanded, setExpanded] = useState(defaultExpanded);
  // Folding replaces the button that was pressed: move focus to the one that undoes it.
  const toggled = useRef(false);
  const toggle = (next: boolean) => {
    toggled.current = true;
    setExpanded(next);
  };
  const takeFocus = (button: HTMLButtonElement | null) => {
    if (!button || !toggled.current) return;
    toggled.current = false;
    button.focus();
  };

  if (!expanded) {
    return (
      <button
        ref={takeFocus}
        type="button"
        aria-expanded={false}
        onClick={() => toggle(true)}
        className="inline-flex items-center gap-1.5 self-start rounded-full bg-mila-tint py-1 pr-3 pl-1 text-xs font-bold text-mila-ink transition hover:brightness-95 focus-visible:ring-[3px] focus-visible:ring-mila-bright/50 focus-visible:outline-none"
      >
        <MilaAvatar size="xs" />
        {chip}
      </button>
    );
  }

  return (
    <div id={id}>
      <MilaBar
        status={status}
        message={title}
        detail={body}
        actions={
          <>
            {actions}
            <Button
              ref={takeFocus}
              size="icon-xs"
              variant="ghost"
              aria-expanded
              aria-controls={id}
              aria-label={t('collapse')}
              className="text-mila-ink/75 hover:text-mila-ink"
              onClick={() => toggle(false)}
            >
              <ChevronUp aria-hidden />
            </Button>
          </>
        }
      />
    </div>
  );
}
