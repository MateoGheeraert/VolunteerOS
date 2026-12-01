'use client';

import { Sparkles, Users } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import type { PromotionState } from '@/api/generated/types.gen';
import { MilaAddAll, MilaBar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { milaRunStatus } from '@/features/ai/mila-run';
import { useAiLive } from '@/features/ai/use-ai-live';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { acceptPromoActionsAsIs } from '@/server/promotion/actions';
import { asIsPromoItem, type PromoAction } from '../schemas';
import { AskPromotionDialog } from './ask-promotion-dialog';
import { promotionBarDetail, promotionBarMessage } from './bar';

/**
 * Mila in one line on the Promotie tab: what she is doing, "Alles toevoegen" for her actions
 * (with their budget lines), and a button that opens the dialog to ask her for a plan.
 */
export function PromotionMilaBar({
  eventId,
  state,
  actions,
  hasPlan,
}: {
  eventId: string;
  state: PromotionState;
  /** Her actions still to decide on. */
  actions: PromoAction[];
  /** She made a plan before: the button asks for a new one. */
  hasPlan: boolean;
}) {
  const t = useTranslations('mila.promotion');
  const tAudience = useTranslations('promotion.audience');
  const feedback = useActionFeedback();
  useAiLive(eventId);
  const [open, setOpen] = useState(false);
  const { guard } = state;
  const run = milaRunStatus(state.mila?.run ? [state.mila.run] : []);
  const thinking = run.status === 'thinking';
  const pending = actions.length;
  const addAll = useAction(acceptPromoActionsAsIs.bind(null, eventId), feedback);

  const barState = { guard: guard.state, thinking, pending, hasPlan };
  const message = promotionBarMessage(barState);
  const detail = promotionBarDetail(barState);

  return (
    <>
      <MilaBar
        status={run.status}
        failureReason={run.failureReason}
        message={t(`bar.${message}`, { count: pending })}
        detail={detail && t(`bar.${detail}`)}
        actions={
          <>
            <MilaAddAll
              count={pending}
              onAddAll={() =>
                addAll.executeAsync({
                  items: actions.map((action) => asIsPromoItem(action, true)),
                })
              }
            />
            {guard.state === 'blocked' && (
              <Button size="sm" variant={pending > 1 ? 'mila-soft' : 'mila'} asChild>
                <Link href="?publiek=open" scroll={false}>
                  <Users aria-hidden />
                  {tAudience('fill')}
                </Link>
              </Button>
            )}
            {guard.state === 'ready' && (
              <Button
                size="sm"
                variant={pending > 1 ? 'mila-soft' : 'mila'}
                disabled={thinking}
                onClick={() => setOpen(true)}
              >
                <Sparkles aria-hidden />
                {hasPlan ? t('bar.remake') : t('bar.help')}
              </Button>
            )}
          </>
        }
      />
      {guard.state === 'ready' && (
        <AskPromotionDialog
          eventId={eventId}
          context={state}
          open={open}
          onOpenChange={setOpen}
          pending={pending}
          hasPlan={hasPlan}
        />
      )}
    </>
  );
}
