'use client';

import { CalendarRange, Check, Flag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PromotionState } from '@/api/generated/types.gen';
import { IconBlob } from '@/components/layout/icon-blob';
import { MILA_NAME, MilaBadge } from '@/components/mila';
import { TaskStatusBadge } from '@/features/tasks/task-badges';
import { isOverdue } from '@/features/tasks/task-rules';
import { formatDay } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PromoAction, PromotionTask, TimelineGroup } from './schemas';

type Marker = 'planned' | 'done' | 'overdue' | 'suggestion';

/** A dot on the timeline's line. The ring hides the line behind it. */
function Dot({ kind }: { kind: Marker }) {
  if (kind === 'done') {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-status-ok text-white ring-4 ring-card">
        <Check className="size-3" strokeWidth={3} aria-hidden />
      </span>
    );
  }
  return (
    <span
      className={cn(
        'size-3.5 rounded-full ring-4 ring-card',
        kind === 'planned' && 'bg-primary',
        kind === 'overdue' && 'bg-status-bad',
        kind === 'suggestion' && 'border-2 border-dashed border-mila bg-card',
      )}
    />
  );
}

/** Positions a dot on the line, from inside an item that is indented past it. */
function ItemMarker({ kind }: { kind: Marker }) {
  return (
    <span aria-hidden className="absolute top-4 -left-9 grid w-6 place-items-center">
      <Dot kind={kind} />
    </span>
  );
}

/** What the timeline draws, the same for who manages the event and who only reads it. */
export interface TimelineProps {
  state: PromotionState;
  eventId: string;
  groups: TimelineGroup[];
  /** Brussels calendar days. */
  eventStartDate: string;
  today: string;
  /** Her proposals are in the legend only where she shows. */
  milaShown: boolean;
}

/**
 * Weeks before the event as a line with dots, from far ahead to the event itself: tasks are solid
 * dots (green when done, red when late), Mila's proposals dashed. Tasks without a date come last.
 */
export function Timeline({
  state,
  eventId,
  groups,
  eventStartDate,
  today,
  milaShown,
  headerAction,
  renderAction,
}: TimelineProps & {
  headerAction?: ReactNode;
  renderAction?: (action: PromoAction, marker: ReactNode) => ReactNode;
}) {
  const t = useTranslations('promotion');
  const tCommon = useTranslations('mila.common');
  const dated = groups.filter((group) => group.type !== 'none');
  const undated = groups.find((group) => group.type === 'none');

  const renderGroup = (group: TimelineGroup) => (
    <li key={group.key} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid w-6 place-items-center">
          <span
            className={cn(
              'size-2.5 rounded-full ring-4 ring-card',
              group.type === 'overdue' ? 'bg-status-bad' : 'bg-muted-foreground/40',
            )}
          />
        </span>
        <h3
          className={cn(
            'text-sm font-bold',
            group.type === 'overdue' ? 'text-status-bad' : 'text-muted-foreground',
          )}
        >
          {group.type === 'overdue'
            ? t('timeline.overdue')
            : group.type === 'none'
              ? t('timeline.noDate')
              : t('timeline.week', { weeks: group.weeks })}
        </h3>
      </div>
      <ul className="flex flex-col gap-3 pl-9">
        {group.items.map((item) => {
          if (item.kind === 'action') {
            return renderAction?.(item.action, <ItemMarker kind="suggestion" />);
          }
          const { task } = item;
          const overdue = isOverdue(task, today);
          return (
            <TaskRow
              key={task.id}
              eventId={eventId}
              task={task}
              overdue={overdue}
              marker={
                <ItemMarker
                  kind={task.status === 'done' ? 'done' : overdue ? 'overdue' : 'planned'}
                />
              }
            />
          );
        })}
      </ul>
    </li>
  );

  return (
    <section className="flex flex-col gap-5 rounded-card bg-card p-5 shadow-soft sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconBlob icon={CalendarRange} tone="brand" className="size-9 [&>svg]:size-4" />
          <div className="flex flex-col">
            <h2 className="text-lg">{t('timeline.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('timeline.subtitle')}</p>
          </div>
        </div>
        {headerAction}
      </header>

      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-xs font-bold text-muted-foreground">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {(
            ['planned', 'done', 'overdue', ...(milaShown ? (['suggestion'] as const) : [])] as const
          ).map((kind) => (
            <li key={kind} className="flex items-center gap-2">
              <span className="grid w-5 place-items-center">
                <Dot kind={kind} />
              </span>
              {kind === 'suggestion'
                ? tCommon('proposalBy', { name: MILA_NAME })
                : t(`timeline.legend.${kind}`)}
            </li>
          ))}
        </ul>
        <span>{t('metric', state.metric)}</span>
      </div>

      {groups.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('timeline.empty')}</p>
      )}

      <div className="relative">
        <span
          aria-hidden
          className="absolute top-3 bottom-3 left-[11px] w-0.5 rounded-full bg-muted-foreground/30"
        />
        <ol className="relative flex flex-col gap-6">
          {dated.map(renderGroup)}
          <li className="flex items-center gap-3">
            <span className="grid size-6 place-items-center rounded-full bg-primary text-primary-foreground ring-4 ring-card">
              <Flag className="size-3.5" aria-hidden />
            </span>
            <p className="text-sm font-bold">
              {t('timeline.eventNode')}{' '}
              <span className="font-normal text-muted-foreground">
                · {formatDay(eventStartDate)}
              </span>
            </p>
          </li>
          {undated && renderGroup(undated)}
        </ol>
      </div>
    </section>
  );
}

function TaskRow({
  eventId,
  task,
  overdue,
  marker,
}: {
  eventId: string;
  task: PromotionTask;
  overdue: boolean;
  marker: ReactNode;
}) {
  const t = useTranslations('promotion.timeline');
  const done = task.status === 'done';
  return (
    <li className="relative flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-background px-4 py-3">
      {marker}
      <TaskStatusBadge status={task.status} overdue={overdue} />
      <Link
        href={`/events/${eventId}/tasks`}
        className={cn(
          'min-w-0 flex-1 font-bold underline-offset-4 hover:underline',
          done && 'text-muted-foreground',
        )}
      >
        {task.title}
      </Link>
      {task.fromMila && <MilaBadge label={t('fromMila', { name: MILA_NAME })} />}
      <span className="text-sm text-muted-foreground">
        {[task.assigneeName, task.dueDate && formatDay(task.dueDate)].filter(Boolean).join(' · ')}
      </span>
    </li>
  );
}
