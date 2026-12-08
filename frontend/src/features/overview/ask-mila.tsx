'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { MILA_NAME, MilaAvatar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { useAiLive } from '@/features/ai/use-ai-live';

/**
 * "Vraag Mila" in the overview's header: opens her tab, with her chat and her proposals for the
 * tasks (docs/info.md §7.13). The button counts her open questions. It also keeps the overview
 * live, so her hints and the cards follow her runs.
 */
export function AskMila({ eventId, openQuestions }: { eventId: string; openQuestions: number }) {
  const t = useTranslations('overview');
  useAiLive(eventId);

  return (
    <Button variant="mila-soft" asChild>
      <Link href={`/events/${eventId}/mila`}>
        <MilaAvatar size="xs" />
        {t('askMila', { name: MILA_NAME })}
        {openQuestions > 0 && (
          <>
            <span
              aria-hidden
              className="grid h-5 min-w-5 place-items-center rounded-full bg-mila px-1.5 text-xs text-white"
            >
              {openQuestions}
            </span>
            <span className="sr-only">{t('openQuestions', { count: openQuestions })}</span>
          </>
        )}
      </Link>
    </Button>
  );
}
