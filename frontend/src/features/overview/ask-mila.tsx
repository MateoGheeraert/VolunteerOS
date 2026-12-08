'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { MILA_NAME, MilaAvatar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { useAiLive } from '@/features/ai/use-ai-live';

/**
 * "Vraag Mila" in the overview's header: opens her chat (docs/info.md §7.13). Her open questions
 * wait on the task page, so their count is a link there. It also keeps the overview live, so her
 * hints and the cards follow her runs.
 */
export function AskMila({ eventId, openQuestions }: { eventId: string; openQuestions: number }) {
  const t = useTranslations('overview');
  useAiLive(eventId);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="mila-soft" asChild>
        <Link href={`/events/${eventId}/mila`}>
          <MilaAvatar size="xs" />
          {t('askMila', { name: MILA_NAME })}
        </Link>
      </Button>
      {openQuestions > 0 && (
        <Link
          href={`/events/${eventId}/tasks`}
          className="inline-flex h-9 items-center rounded-full bg-mila px-3 text-sm font-bold text-white outline-none hover:brightness-110 focus-visible:ring-[3px] focus-visible:ring-mila-bright/50"
        >
          {t('openQuestions', { count: openQuestions })}
        </Link>
      )}
    </div>
  );
}
