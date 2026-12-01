import { Megaphone } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { formatDay } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MilaWorking, OverviewMilaHint } from './mila-hint';
import { Counts, EmptyState, OverviewCard } from './overview-card';
import { hintFor, type OverviewCardProps } from './overview-types';

/**
 * Promotie (docs/info.md §7.11): the open and overdue Promotie tasks and the next one. Mila speaks
 * here like in the other cards: to make a plan when there is none yet, or about the actions she
 * proposed. Red when a Promotie task is overdue.
 */
export async function PromotionCard({
  eventId,
  overview,
  canManage,
  className,
}: OverviewCardProps) {
  const t = await getTranslations('overview.promotion');
  const { promotion, phase, mila } = overview;
  const href = `/events/${eventId}/promotion`;
  const card = {
    title: t('title'),
    icon: Megaphone,
    status: promotion.status,
    href,
    viewLabel: t('view'),
    className,
  };

  const hint = hintFor(overview, 'promotion');
  const milaHint = hint && (
    <OverviewMilaHint
      // A new key when the hint changes or gets highlighted: it opens or closes accordingly.
      key={`${hint.key}:${hint.fingerprint}:${hint.highlighted}`}
      eventId={eventId}
      hint={hint}
      pending={promotion.pendingActions}
      plan={promotion}
    />
  );
  const working = mila.enabled && mila.makingPromotionPlan && <MilaWorking on="promotion" />;

  if (promotion.open + promotion.done === 0) {
    return (
      <OverviewCard {...card}>
        {working}
        {/* Highlighted, Mila is the empty state; otherwise her chip sits below it. */}
        {hint?.highlighted ? (
          milaHint
        ) : (
          <>
            <EmptyState
              title={t('emptyTitle')}
              body={phase === 'after' ? t('emptyAfter') : t('emptyBody')}
              action={
                canManage &&
                phase === 'before' &&
                !promotion.hasPlan && (
                  <Button asChild size="sm">
                    <Link href={href}>{t('emptyAction')}</Link>
                  </Button>
                )
              }
            />
            {milaHint}
          </>
        )}
      </OverviewCard>
    );
  }

  const { next } = promotion;
  return (
    <OverviewCard {...card}>
      <p className="text-base font-extrabold">
        {promotion.open > 0 ? t('headline', { open: promotion.open }) : t('allDone')}
      </p>
      <Counts
        items={[
          { key: 'overdue', label: t('overdue'), value: promotion.overdue, tone: 'bad' },
          { key: 'done', label: t('done'), value: promotion.done },
        ]}
      />
      {next && (
        <div className="flex flex-col gap-0.5 rounded-card bg-muted/60 px-3 py-2">
          <span className="text-xs font-bold text-muted-foreground">{t('next')}</span>
          <span className="truncate text-sm font-bold">{next.title}</span>
          <span
            className={cn(
              'text-xs font-bold',
              next.overdue ? 'text-status-bad' : 'text-muted-foreground',
            )}
          >
            {next.dueDate ? t('dueOn', { date: formatDay(next.dueDate) }) : t('noDate')}
          </span>
        </div>
      )}
      {working}
      {milaHint}
    </OverviewCard>
  );
}
