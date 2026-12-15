'use client';

import { CalendarClock, MapPin, UserRound, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { AiSuggestion, Label } from '@/api/generated/types.gen';
import { Badge } from '@/components/ui/badge';
import { Citations } from '@/features/ai/citations';
import { EstimateBasis } from '@/features/budget/mila/proposed-budget-rows';
import { LabelChip, labelsOf } from '@/features/labels/label-chip';
import { shiftSlot } from '@/features/planning/planning-rules';
import { PriorityBadge } from '@/features/tasks/task-badges';
import { formatDay, formatShiftTime } from '@/lib/format';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';

/**
 * Everything a proposal adds or changes, as its page shows it: what accepting it in the chat
 * creates, so the organizer decides here knowing all of it. Then why, and what it is based on.
 */
export function ProposalDetails({
  proposal,
  labels,
}: {
  proposal: AiSuggestion;
  /** The event's labels, to name a budget line's. */
  labels: Label[];
}) {
  return (
    <>
      <What proposal={proposal} labels={labels} />
      {proposal.explanation && <p className="text-sm text-mila-ink">{proposal.explanation}</p>}
      <Citations citations={proposal.citations} />
    </>
  );
}

function What({ proposal, labels }: { proposal: AiSuggestion; labels: Label[] }) {
  const t = useTranslations('mila.chat.proposals.details');
  const tTasks = useTranslations('mila.tasks');
  const tBudget = useTranslations('mila.budget');
  const tPromo = useTranslations('mila.promotion');
  const tCards = useTranslations('mila.planning.cards');
  const tCommon = useTranslations('mila.common');
  const tAll = useTranslations();

  switch (proposal.kind) {
    case 'task_suggestion': {
      const { payload } = proposal;
      return (
        <>
          {payload.description && <Description text={payload.description} />}
          <Facts>
            <PriorityBadge priority={payload.priority} />
            <Fact icon={CalendarClock}>
              {payload.dueDate ? formatDay(payload.dueDate) : t('noDueDate')}
            </Fact>
            <Fact icon={UserRound}>{t('unassigned')}</Fact>
          </Facts>
          <LabelsFact ids={payload.labelIds ?? []} labels={labels} />
        </>
      );
    }
    case 'update_event':
      return (
        <p className="text-sm">
          <span className="font-bold text-mila">
            {tTasks('fillIn', { field: tTasks(`eventField.${proposal.payload.field}`) })}:{' '}
          </span>
          <span className="whitespace-pre-line">{proposal.payload.value}</span>
        </p>
      );
    case 'question':
      return proposal.payload.options.length > 0 ? null : (
        <p className="text-sm text-muted-foreground">{t('openQuestion')}</p>
      );
    case 'budget_line': {
      const { payload } = proposal;
      const isIncome = payload.type === 'income';
      return (
        <>
          <dl className="grid grid-cols-3 gap-2 rounded-lg bg-card px-3 py-2 text-sm tabular-nums">
            <Amount label={t('type')}>{isIncome ? tBudget('income') : tBudget('expense')}</Amount>
            <Amount label={tAll('budget.estimated')}>
              {payload.estimate ? (
                <span className={cn('font-bold', isIncome ? 'text-status-ok' : 'text-status-bad')}>
                  {isIncome ? '+ ' : '− '}
                  {formatCents(payload.estimate.cents)}
                </span>
              ) : (
                <span className="text-muted-foreground">{t('fillInYourself')}</span>
              )}
            </Amount>
            <Amount label={tAll('budget.actual')}>
              {payload.actualCents ? (
                <span className={cn('font-bold', isIncome ? 'text-status-ok' : 'text-status-bad')}>
                  {isIncome ? '+ ' : '− '}
                  {formatCents(payload.actualCents)}
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </Amount>
          </dl>
          <LabelsFact ids={payload.labelIds} labels={labels} />
          <Facts>
            <Badge variant="secondary">{tBudget(`origin.${payload.origin}`)}</Badge>
            {payload.task && (
              <Badge variant="outline">{tBudget('forTask', { title: payload.task.title })}</Badge>
            )}
            {payload.supplier && (
              <Badge variant="outline">
                {tBudget('supplier', { name: payload.supplier.name })}
              </Badge>
            )}
          </Facts>
          <p className="text-xs text-muted-foreground">
            <EstimateBasis line={proposal} />
          </p>
        </>
      );
    }
    case 'team_suggestion': {
      const { payload } = proposal;
      return (
        <>
          {payload.description && <Description text={payload.description} />}
          {payload.defaultMeetingPoint && (
            <Facts>
              <Fact icon={MapPin}>{t('meetingPoint', { place: payload.defaultMeetingPoint })}</Fact>
            </Facts>
          )}
          <ul className="flex flex-col gap-1 text-sm">
            {payload.shifts.map((shift) => (
              <li key={`${shift.startsAt}-${shift.endsAt}`}>
                <Shift
                  startsAt={shift.startsAt}
                  endsAt={shift.endsAt}
                  people={tCards('people', { count: shift.capacity })}
                  requested={shift.requested}
                />
              </li>
            ))}
          </ul>
        </>
      );
    }
    case 'shift_change': {
      const { payload } = proposal;
      return (
        <>
          <Shift
            team={payload.teamName}
            startsAt={payload.startsAt}
            endsAt={payload.endsAt}
            people={
              payload.type === 'capacity' && payload.fromCapacity !== null
                ? tCards('capacityProposal', { to: payload.capacity, from: payload.fromCapacity })
                : t('newShift', { people: tCards('people', { count: payload.capacity }) })
            }
            requested={payload.requested}
          />
          {payload.type === 'add_shift' && (
            <Facts>
              <Fact icon={MapPin}>
                {payload.meetingPoint
                  ? t('meetingPoint', { place: payload.meetingPoint })
                  : t('teamMeetingPoint')}
              </Fact>
            </Facts>
          )}
        </>
      );
    }
    case 'promo_action': {
      const { payload } = proposal;
      return (
        <>
          <Facts>
            <Badge variant="brand">{tPromo(`action.type.${payload.type}`)}</Badge>
            <Badge variant="outline">{tPromo(`action.effort.${payload.effort}`)}</Badge>
            <Badge variant="outline">
              {payload.estimatedCostCents === 0
                ? tPromo('action.free')
                : formatCents(payload.estimatedCostCents)}
            </Badge>
            <span className="text-muted-foreground">
              {tCommon('dueBy', { date: formatDay(payload.dueDate) })}
            </span>
          </Facts>
          {payload.audience && (
            <p className="text-sm text-muted-foreground">
              {tPromo('action.audience', { audience: payload.audience })}
            </p>
          )}
          {payload.estimatedCostCents > 0 && (
            <p className="text-xs text-muted-foreground">{t('withBudgetLine')}</p>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer font-bold text-mila-ink">
              {tPromo('action.howTo')}
            </summary>
            <p className="mt-1.5 whitespace-pre-line text-muted-foreground">{payload.howTo}</p>
          </details>
        </>
      );
    }
    default:
      return null;
  }
}

/** One amount of a budget line, under its column title as on the budget page. */
function Amount({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** "Labels: Bar, Opbouw", as chips; "geen" when it has none. */
function LabelsFact({ ids, labels }: { ids: string[]; labels: Label[] }) {
  const t = useTranslations('mila.chat.proposals.details');
  const tAll = useTranslations();
  const shown = labelsOf(labels, ids);
  return (
    <Facts>
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-muted-foreground">{tAll('budget.labels')}:</span>
        {shown.length > 0 ? (
          shown.map((label) => <LabelChip key={label.id} label={label} />)
        ) : (
          <span className="text-muted-foreground">{t('noLabels')}</span>
        )}
      </span>
    </Facts>
  );
}

function Description({ text }: { text: string }) {
  return <p className="text-sm whitespace-pre-line text-muted-foreground">{text}</p>;
}

function Facts({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">{children}</div>;
}

function Fact({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-muted-foreground">
      <Icon className="size-4" aria-hidden />
      {children}
    </span>
  );
}

/** "Bar · za 19 dec · 18:00–01:00 · 4 personen", and the times asked for when it was cut. */
function Shift({
  team,
  startsAt,
  endsAt,
  people,
  requested,
}: {
  team?: string;
  startsAt: string;
  endsAt: string;
  people: string;
  requested?: { startsAt: string; endsAt: string } | null;
}) {
  const tCards = useTranslations('mila.planning.cards');
  return (
    <span className="flex flex-col gap-0.5 text-sm">
      <span>
        {team && <span className="font-bold">{team} · </span>}
        <span className="font-semibold text-mila-ink">{shiftSlot(startsAt, endsAt)}</span>
        <span className="text-muted-foreground"> · {people}</span>
      </span>
      {requested && (
        <span className="text-xs font-semibold text-status-warn">
          {tCards('trimmed', { time: formatShiftTime(requested.startsAt, requested.endsAt) })}
        </span>
      )}
    </span>
  );
}
