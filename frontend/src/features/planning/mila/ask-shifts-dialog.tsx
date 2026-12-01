'use client';

import { useTranslations } from 'next-intl';
import { MILA_NAME, MilaAskDialog } from '@/components/mila';
import { useAskMila } from '@/features/ai/use-ask-mila';
import { requestShiftSuggestions } from '@/server/ai/planning-actions';

/**
 * "Stel teams en shiften voor", on the planning page and from the overview: say what you need
 * ("twee shiften afwas, twee aan de bar"), or leave it empty and Mila proposes from the previous
 * edition and the rules of thumb.
 */
export function AskShiftsDialog({
  eventId,
  open,
  onOpenChange,
  pending,
}: {
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Proposals still open: a new request replaces them. */
  pending: number;
}) {
  const t = useTranslations('mila.planning.ask');
  const ask = useAskMila(requestShiftSuggestions, eventId, onOpenChange);
  return (
    <MilaAskDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title', { name: MILA_NAME })}
      description={t('description')}
      label={t('label')}
      placeholder={t('placeholder')}
      help={t('help')}
      replaces={pending > 0}
      submitLabel={(asked) => (asked ? t('submitAsked') : t('submitFree'))}
      {...ask}
    />
  );
}
