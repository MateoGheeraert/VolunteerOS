'use client';

import { Plus, X } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { AllocationPlacement, Planning } from '@/api/generated/types.gen';
import {
  MILA_NAME,
  MilaAddAll,
  MilaAvatar,
  MilaBadge,
  MilaBubble,
  MilaProposal,
} from '@/components/mila';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { shiftSlot } from '@/features/planning/planning-rules';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { acceptPlacements, discardPlacements } from '@/server/ai/planning-actions';
import type { AllocationSuggestion, PlacementRef } from './schemas';

/** Mila's open allocation, and what the board can do with its draft chips. */
export interface Proposal {
  placements: AllocationPlacement[];
  busy: boolean;
  accept: (placements: PlacementRef[]) => void;
  discard: (placements: PlacementRef[]) => void;
}

const ref = ({ applicationId, shiftId }: PlacementRef) => ({ applicationId, shiftId });

/**
 * Takes over or drops placements of Mila's proposal: all, a shift's, a person's or one. Accepted
 * ones become proposed assignments; nobody is told anything until the schedule is published.
 */
export function useProposal(
  eventId: string,
  suggestion: AllocationSuggestion | null,
): Proposal | null {
  const t = useTranslations('mila.planning.allocation');
  const feedback = useActionFeedback();
  const accept = useAction(acceptPlacements.bind(null, eventId), {
    onSuccess: ({ data }) => {
      // No word when it all went through; only when the board changed meanwhile.
      if (data && data.skipped > 0) {
        toast.warning(t('acceptedSkipped', { placed: data.placed, skipped: data.skipped }));
      }
      feedback.onSuccess();
    },
    onError: feedback.onError,
  });
  const discard = useAction(discardPlacements.bind(null, eventId), feedback);
  if (!suggestion) return null;
  const body = (placements: PlacementRef[]) => ({
    suggestionId: suggestion.id,
    placements: placements.map(ref),
  });
  return {
    placements: suggestion.payload.placements,
    busy: accept.isPending || discard.isPending,
    accept: (placements) => accept.execute(body(placements)),
    discard: (placements) => discard.execute(body(placements)),
  };
}

/**
 * A volunteer Mila proposes for a shift, on the board next to the real ones: dashed, in her
 * colors, until the organizer adds it (+) or drops it (✗).
 */
export function MilaDraftChip({
  name,
  placement,
  proposal,
  editable,
}: {
  name: string;
  placement: AllocationPlacement;
  proposal: Proposal;
  editable: boolean;
}) {
  const t = useTranslations('mila.planning.allocation');
  const tCommon = useTranslations('mila.common');
  const why = placement.reasons.map((reason) => t(`reasons.${reason}`)).join(' · ');
  const label = tCommon('proposalBy', { name: MILA_NAME });
  return (
    <MilaProposal
      as="span"
      className="inline-flex items-center gap-0.5 rounded-full py-0.5 pr-0.5 pl-1 text-sm font-bold text-mila-ink"
    >
      <MilaAvatar size="xs" />
      <span className="sr-only">{label}: </span>
      {why ? (
        // Why this person, one tap or Enter away: a tooltip would leave out touch.
        <Popover>
          <PopoverTrigger className="rounded-full px-1 underline decoration-dotted underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-mila-bright/50">
            {name}
            <span className="sr-only">, {t('why')}</span>
          </PopoverTrigger>
          <PopoverContent className="w-64 gap-1 text-sm">
            <p className="font-bold text-mila-ink">{label}</p>
            <p className="text-muted-foreground">{why}</p>
          </PopoverContent>
        </Popover>
      ) : (
        <span className="px-1">{name}</span>
      )}
      {editable && (
        <>
          <button
            type="button"
            disabled={proposal.busy}
            onClick={() => proposal.accept([placement])}
            aria-label={t('acceptOne', { name })}
            className="grid size-6 place-items-center rounded-full text-status-ok hover:bg-status-ok-bg"
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            disabled={proposal.busy}
            onClick={() => proposal.discard([placement])}
            aria-label={t('discardOne', { name })}
            className="grid size-6 place-items-center rounded-full text-mila-ink/60 hover:bg-card"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </>
      )}
    </MilaProposal>
  );
}

/** "2 toevoegen" on a shift card: the shift's draft chips at once. */
export function AcceptShiftDrafts({
  placements,
  proposal,
}: {
  placements: AllocationPlacement[];
  proposal: Proposal;
}) {
  const t = useTranslations('mila.planning.allocation');
  if (placements.length < 2) return null;
  return (
    <Button
      size="xs"
      variant="mila-soft"
      className="self-start"
      disabled={proposal.busy}
      onClick={() => proposal.accept(placements)}
    >
      <Plus data-icon="inline-start" aria-hidden />
      {t('acceptShift', { count: placements.length })}
    </Button>
  );
}

/**
 * Mila explains her proposal above the board: what she filled, and every place left open with
 * the solver's reason ("Kassa laat: 1 plaats tekort, niemand anders is beschikbaar"), and who she
 * could not place. "Alles toevoegen" or "Niet nodig".
 */
export function AllocationBanner({
  eventId,
  suggestion,
  proposal,
  planning,
}: {
  eventId: string;
  suggestion: AllocationSuggestion;
  proposal: Proposal;
  planning: Planning;
}) {
  const t = useTranslations('mila.planning.allocation');
  const tCommon = useTranslations('mila.common');
  const reject = useRejectSuggestion(eventId, suggestion.id);
  const { payload } = suggestion;
  const shiftById = new Map(planning.shifts.map((s) => [s.id, s]));
  const teamName = new Map(planning.teams.map((team) => [team.id, team.name]));
  const nameOf = new Map(planning.applications.map((a) => [a.id, a.name]));
  const open = payload.placements.length;
  const busy = proposal.busy || reject.isPending;

  return (
    <MilaBubble
      badge={open > 0 && <MilaBadge className="self-start" />}
      message={open > 0 ? t('title', { count: open }) : t('titleNone')}
      detail={suggestion.explanation}
    >
      {payload.accepted > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('alreadyTaken', { count: payload.accepted })}
        </p>
      )}
      {payload.gaps.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-bold">{t('gapsTitle')}</p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {payload.gaps.map((gap) => {
              const shift = shiftById.get(gap.shiftId);
              if (!shift) return null;
              return (
                <li key={gap.shiftId}>
                  <span className="font-bold">
                    {teamName.get(shift.teamId)} · {shiftSlot(shift.startsAt, shift.endsAt)}
                  </span>
                  : {t('gap', { count: gap.missing })}, {t(`gapReasons.${gap.reason}`)}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {payload.unplaced.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-bold">{t('unplacedTitle')}</p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {payload.unplaced.map((person) => (
              <li key={person.applicationId}>
                <span className="font-bold">{nameOf.get(person.applicationId)}</span>:{' '}
                {t(`unplacedReasons.${person.reason}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {payload.rulesFromNotes > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('fromNotes', { count: payload.rulesFromNotes })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <MilaAddAll
          count={open}
          from={1}
          disabled={busy}
          onAddAll={() => proposal.accept(payload.placements)}
        />
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => reject.execute()}>
          <X aria-hidden />
          {open > 0 ? tCommon('notNeeded') : t('close')}
        </Button>
      </div>
      {open > 0 && <p className="text-xs text-muted-foreground">{t('nobodyTold')}</p>}
    </MilaBubble>
  );
}
