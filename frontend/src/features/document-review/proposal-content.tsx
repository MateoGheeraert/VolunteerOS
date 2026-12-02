import { useTranslations } from 'next-intl';
import type { DocumentProposal } from '@/api/generated/types.gen';
import { formatDateTime, formatDay, formatShiftTime, utcIsoToBrussels } from '@/lib/format';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { supplierOfLine } from './review';

/** What one proposal would add, as the organizer reads it. */
export function ProposalContent({
  proposal,
  proposals,
  off,
}: {
  proposal: DocumentProposal;
  /** All of them: a budget line shows whether its supplier comes along. */
  proposals: readonly DocumentProposal[];
  off: ReadonlySet<string>;
}) {
  const t = useTranslations();
  const { payload } = proposal;
  const detail = 'text-sm text-muted-foreground';

  switch (payload.type) {
    case 'event_field':
      return (
        <Lines title={proposal.title}>
          <p className="text-sm whitespace-pre-line">
            {payload.field === 'setupStartsAt' || payload.field === 'teardownEndsAt'
              ? formatDateTime(payload.value)
              : payload.value}
          </p>
        </Lines>
      );
    case 'audience': {
      const value = (() => {
        switch (payload.field) {
          case 'audiences':
            return payload.value.map((value) => t(`promotion.audienceOption.${value}`)).join(', ');
          case 'ages':
            return t('promotion.audience.ageRange', {
              min: payload.value.min ?? '…',
              max: payload.value.max ?? '…',
            });
          case 'entryPriceCents':
            return payload.value === 0 ? t('promotion.audience.free') : formatCents(payload.value);
          case 'promotionBudgetCents':
            return formatCents(payload.value);
          default:
            return payload.value;
        }
      })();
      return (
        <Lines title={proposal.title}>
          <p className="text-sm whitespace-pre-line">{value}</p>
        </Lines>
      );
    }
    case 'task':
      return (
        <Lines title={payload.title}>
          <p className={detail}>
            {[
              payload.dueDate && t('documentReview.dueOn', { date: formatDay(payload.dueDate) }),
              payload.assignee &&
                (payload.assignee.userId
                  ? payload.assignee.name
                  : t('documentReview.noAccount', { name: payload.assignee.name })),
              payload.status === 'done' && t('taskStatus.done'),
              payload.priority === 'high' && t('documentReview.highPriority'),
            ]
              .filter(Boolean)
              .join(' · ') || t('documentReview.noDateNoOne')}
          </p>
          {payload.description && (
            <p className="text-sm whitespace-pre-line">{payload.description}</p>
          )}
        </Lines>
      );
    case 'team':
      return (
        <Lines title={payload.name}>
          <ul className={cn(detail, 'flex flex-col gap-0.5')}>
            {payload.shifts.map((shift) => (
              <li key={shift.startsAt}>
                {formatDay(utcIsoToBrussels(shift.startsAt).date)}{' '}
                {formatShiftTime(shift.startsAt, shift.endsAt)} ·{' '}
                {t('documentReview.places', { count: shift.capacity })}
                {shift.requested &&
                  ` ${t('documentReview.cut', {
                    time: formatShiftTime(shift.requested.startsAt, shift.requested.endsAt),
                  })}`}
              </li>
            ))}
          </ul>
          {payload.description && <p className="text-sm">{payload.description}</p>}
        </Lines>
      );
    case 'budget_line': {
      const supplier = supplierOfLine(payload, proposals, off);
      const income = payload.entryType === 'income';
      return (
        <Lines
          title={payload.title}
          aside={
            <span
              className={cn(
                'shrink-0 text-sm font-bold tabular-nums',
                income ? 'text-status-ok' : 'text-status-bad',
              )}
            >
              {income ? '+' : '−'} {formatCents(payload.estimatedCents)}
            </span>
          }
        >
          <p className={detail}>
            {[
              t('documentReview.estimate'),
              supplier && t(`documentReview.supplier.${supplier.state}`, { name: supplier.name }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {payload.notes && <p className="text-sm whitespace-pre-line">{payload.notes}</p>}
        </Lines>
      );
    }
    case 'supplier':
      return (
        <Lines title={payload.name}>
          <p className={detail}>
            {[
              t(`supplierCategory.${payload.category}`),
              payload.contactName,
              payload.email,
              payload.phone,
              payload.website,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </Lines>
      );
  }
}

function Lines({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-start justify-between gap-3">
        <span className="font-semibold break-words">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}
