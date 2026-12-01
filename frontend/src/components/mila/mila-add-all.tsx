'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useBusy } from './use-busy';

/**
 * "Alles toevoegen (3)": everything she proposes as it stands. A single proposal has its own
 * button, so nothing below `from`. Busy while `onAddAll` runs (return its promise).
 */
export function MilaAddAll({
  count,
  onAddAll,
  from = 2,
  disabled = false,
}: {
  count: number;
  onAddAll: () => unknown;
  from?: number;
  disabled?: boolean;
}) {
  const t = useTranslations('mila.common');
  const [busy, run] = useBusy();
  if (count < from) return null;
  return (
    <Button size="sm" variant="mila" disabled={disabled || busy} onClick={() => run(onAddAll)}>
      <Plus aria-hidden />
      {t('addAll', { count })}
    </Button>
  );
}
