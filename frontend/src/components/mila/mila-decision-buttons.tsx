'use client';

import { Check, Pencil, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useBusy } from './use-busy';

/**
 * The organizer's decision on one proposal, in the same words everywhere: a new item is added
 * (Plus, "Toevoegen"), a change to something that exists is taken over (Check, "Overnemen"),
 * either can be edited first (Pencil, "Bewerken en toevoegen") or turned down (X, "Niet nodig").
 * Leave out `onAccept` or `onEdit` where a proposal can't be decided that way. The buttons are
 * busy while the accept or reject they started runs (return its promise), and describe themselves
 * with the proposal's title (`describedBy`), so "Toevoegen" says what it adds.
 */
export function MilaDecisionButtons({
  kind,
  onAccept,
  onEdit,
  onReject,
  disabled = false,
  acceptDisabled = false,
  describedBy,
  size = 'sm',
  className,
}: {
  kind: 'new' | 'change';
  onAccept?: () => unknown;
  onEdit?: () => void;
  onReject: () => unknown;
  /** Read-only, or busy with something else on the same proposal. */
  disabled?: boolean;
  /** The proposal can't be accepted as it stands (an invalid number typed in it). */
  acceptDisabled?: boolean;
  describedBy?: string;
  size?: 'sm' | 'xs';
  className?: string;
}) {
  const t = useTranslations('mila.common');
  const [running, run] = useBusy();
  const busy = disabled || running;
  const AcceptIcon = kind === 'new' ? Plus : Check;

  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {onAccept && (
        <Button
          size={size}
          variant="mila"
          disabled={busy || acceptDisabled}
          aria-describedby={describedBy}
          onClick={() => run(onAccept)}
        >
          <AcceptIcon aria-hidden />
          {kind === 'new' ? t('add') : t('apply')}
        </Button>
      )}
      {onEdit && (
        <Button
          size={size}
          variant="mila-soft"
          disabled={busy}
          aria-describedby={describedBy}
          onClick={onEdit}
        >
          <Pencil aria-hidden />
          {t('editAndAdd')}
        </Button>
      )}
      <Button
        size={size}
        variant="ghost"
        disabled={busy}
        aria-describedby={describedBy}
        onClick={() => run(onReject)}
      >
        <X aria-hidden />
        {t('notNeeded')}
      </Button>
    </div>
  );
}
