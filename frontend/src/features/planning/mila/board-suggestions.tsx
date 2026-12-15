'use client';

import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { MilaBadge, MilaDecisionButtons, MilaProposal } from '@/components/mila';
import { Input } from '@/components/ui/input';
import { Citations } from '@/features/ai/citations';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { shiftDay, shiftSlot } from '@/features/planning/planning-rules';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { formatShiftTime } from '@/lib/format';
import { acceptShiftChanges, acceptTeamSuggestions } from '@/server/ai/planning-actions';
import {
  CAPACITY_MAX,
  isCapacity,
  shiftChangeItem,
  teamAsIs,
  type ShiftChangeSuggestion,
  type TeamSuggestion,
} from './schemas';

/**
 * Mila's team and shift proposals in the schedule itself (docs/info.md §7.7.1 A): a new team is a
 * dashed lane below the real ones, an extra shift a dashed card in its team, another capacity a
 * line on the shift it changes. Dashed and lavender means "proposed"; solid means "planned".
 */

const shownOn = (startsAt: string, day: string) => day === 'all' || shiftDay({ startsAt }) === day;

/** "za 19 dec · 17:00–22:00": a proposed shift's day and hours. */
function ShiftTime({ id, startsAt, endsAt }: { id?: string; startsAt: string; endsAt: string }) {
  return (
    <span id={id} className="font-extrabold text-mila-ink">
      {shiftSlot(startsAt, endsAt)}
    </span>
  );
}

/** A proposed shift: the dashed twin of a shift card. */
function GhostShift({
  titleId,
  startsAt,
  endsAt,
  capacity,
  requested,
  children,
}: {
  titleId?: string;
  startsAt: string;
  endsAt: string;
  capacity: ReactNode;
  /** The times asked for, when they ran past the event and the shift was cut to its hours. */
  requested?: { startsAt: string; endsAt: string } | null;
  children?: ReactNode;
}) {
  const t = useTranslations('mila.planning.cards');
  return (
    <MilaProposal as="article" className="flex flex-col gap-2.5 p-3">
      <div className="flex items-start justify-between gap-2">
        <ShiftTime id={titleId} startsAt={startsAt} endsAt={endsAt} />
        <span className="rounded-full bg-card px-2 py-0.5 text-sm font-bold whitespace-nowrap text-mila-ink">
          {capacity}
        </span>
      </div>
      {requested && (
        <p className="rounded-lg bg-status-warn-bg px-2 py-1 text-xs font-semibold text-status-warn">
          {t('trimmed', { time: formatShiftTime(requested.startsAt, requested.endsAt) })}
        </p>
      )}
      {children}
    </MilaProposal>
  );
}

/** A new team Mila proposes, as a dashed lane with its shifts, below the teams you have. */
export function SuggestedTeamLane({
  eventId,
  suggestion,
  day,
  onEdit,
}: {
  eventId: string;
  suggestion: TeamSuggestion;
  day: string;
  onEdit: () => void;
}) {
  const t = useTranslations('mila.planning.cards');
  const titleId = useId();
  const feedback = useActionFeedback();
  const add = useAction(acceptTeamSuggestions.bind(null, eventId), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);
  const { payload } = suggestion;
  const shifts = payload.shifts.filter((shift) => shownOn(shift.startsAt, day));

  return (
    <MilaProposal
      as="section"
      aria-label={t('suggestedTeam', { name: payload.name })}
      className="flex flex-col gap-3 p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <MilaBadge className="self-start" />
          <h2 id={titleId} className="text-base text-mila-ink">
            {t('newTeam', { name: payload.name, count: payload.shifts.length })}
          </h2>
          {payload.description && (
            <p className="text-sm text-muted-foreground">{payload.description}</p>
          )}
        </div>
        <MilaDecisionButtons
          kind="new"
          describedBy={titleId}
          onAccept={() => add.executeAsync({ items: [teamAsIs(suggestion)] })}
          onEdit={onEdit}
          onReject={reject.executeAsync}
        />
      </header>
      {shifts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noneThisDay')}</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3">
          {shifts.map((shift) => (
            <GhostShift
              key={shift.startsAt}
              startsAt={shift.startsAt}
              endsAt={shift.endsAt}
              capacity={t('people', { count: shift.capacity })}
              requested={shift.requested}
            />
          ))}
        </div>
      )}
      <p className="text-sm text-mila-ink">{suggestion.explanation}</p>
      <Citations citations={suggestion.citations} />
    </MilaProposal>
  );
}

/** An extra shift Mila proposes for a team you have: a dashed card among its shifts. */
export function SuggestedExtraShift({
  eventId,
  suggestion,
  capacity,
  onCapacityChange,
}: {
  eventId: string;
  suggestion: ShiftChangeSuggestion;
  /** As typed on the card; "Alles toevoegen" uses it too. */
  capacity: string;
  onCapacityChange: (capacity: string) => void;
}) {
  const t = useTranslations('mila.planning.cards');
  const titleId = useId();
  const feedback = useActionFeedback();
  const { payload } = suggestion;
  const accept = useAction(acceptShiftChanges.bind(null, eventId), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);
  const value = Number(capacity);

  return (
    <GhostShift
      titleId={titleId}
      startsAt={payload.startsAt}
      endsAt={payload.endsAt}
      requested={payload.requested}
      capacity={
        <label className="flex items-center gap-1">
          <Input
            type="number"
            min={1}
            max={CAPACITY_MAX}
            value={capacity}
            disabled={accept.isPending}
            aria-label={t('capacity')}
            onChange={(event) => onCapacityChange(event.target.value)}
            className="h-6 w-14 px-1.5 text-sm"
          />
          {t('peopleShort')}
        </label>
      }
    >
      <MilaBadge className="self-start" />
      {payload.meetingPoint && (
        <p className="text-sm font-semibold text-muted-foreground">
          {t('meetingPoint', { place: payload.meetingPoint })}
        </p>
      )}
      <p className="text-sm text-mila-ink">{suggestion.explanation}</p>
      <Citations citations={suggestion.citations} />
      <MilaDecisionButtons
        kind="new"
        describedBy={titleId}
        acceptDisabled={!isCapacity(value)}
        onAccept={() => accept.executeAsync({ items: [shiftChangeItem(suggestion, value)] })}
        onReject={reject.executeAsync}
      />
    </GhostShift>
  );
}

/** Another capacity for a shift you have: a lavender line on that shift's card. */
export function SuggestedCapacity({
  eventId,
  suggestion,
}: {
  eventId: string;
  suggestion: ShiftChangeSuggestion;
}) {
  const t = useTranslations('mila.planning.cards');
  const titleId = useId();
  const feedback = useActionFeedback();
  const { payload } = suggestion;
  const accept = useAction(acceptShiftChanges.bind(null, eventId), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);

  return (
    <MilaProposal className="flex flex-col gap-2 rounded-xl p-2.5">
      <MilaBadge className="self-start" />
      <p id={titleId} className="text-sm font-bold text-mila-ink">
        {t('capacityProposal', { from: payload.fromCapacity ?? 0, to: payload.capacity })}
      </p>
      <p className="text-xs text-mila-ink/80">{suggestion.explanation}</p>
      <MilaDecisionButtons
        kind="change"
        size="xs"
        describedBy={titleId}
        onAccept={() => accept.executeAsync({ items: [shiftChangeItem(suggestion)] })}
        onReject={reject.executeAsync}
      />
    </MilaProposal>
  );
}

/** The extra shifts proposed for one team on the visible day, or null when there are none. */
export function extraShiftsFor(
  changes: ShiftChangeSuggestion[],
  teamId: string,
  day: string,
  render: (suggestion: ShiftChangeSuggestion) => ReactNode,
): ReactNode {
  const extras = changes.filter(
    (change) =>
      change.payload.type === 'add_shift' &&
      change.payload.teamId === teamId &&
      shownOn(change.payload.startsAt, day),
  );
  return extras.length > 0 ? extras.map(render) : null;
}

/** The capacity proposals for one shift, or null. */
export function capacityFor(
  changes: ShiftChangeSuggestion[],
  shiftId: string,
  render: (suggestion: ShiftChangeSuggestion) => ReactNode,
): ReactNode {
  const found = changes.filter(
    (change) => change.payload.type === 'capacity' && change.payload.shiftId === shiftId,
  );
  return found.length > 0 ? found.map(render) : null;
}
