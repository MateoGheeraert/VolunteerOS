'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Filters leave Mila's proposals out of a list: says how many, and shows everything again. */
export function MilaHiddenProposals({
  count,
  onShowAll,
  as: Root = 'div',
  className,
}: {
  count: number;
  onShowAll: () => void;
  as?: 'div' | 'li';
  className?: string;
}) {
  const t = useTranslations('mila.common');
  if (count === 0) return null;
  return (
    <Root
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 bg-mila-tint/40 px-4 py-2 text-sm text-mila-ink sm:px-5',
        className,
      )}
    >
      {t('hiddenByFilters', { count })}
      <Button size="xs" variant="mila-soft" onClick={onShowAll}>
        {t('showAll')}
      </Button>
    </Root>
  );
}
