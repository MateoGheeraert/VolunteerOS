'use client';

import { ListChecks, Shuffle, Sparkles } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type {
  AiEventState,
  Event,
  Planning,
  PlanningRule,
  RuleDraftResult,
} from '@/api/generated/types.gen';
import { MILA_NAME, MilaAddAll, MilaBar, MilaInput } from '@/components/mila';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { milaRunStatus } from '@/features/ai/mila-run';
import { runAll } from '@/features/ai/run-all';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import {
  acceptShiftChanges,
  acceptTeamSuggestions,
  draftRules,
  requestAllocation,
} from '@/server/ai/planning-actions';
import { AskShiftsDialog } from './ask-shifts-dialog';
import { planningBarMessage } from './proposals';
import { RuleDraftDialog } from './rule-draft-dialog';
import { RulesDialog } from './rules-dialog';
import {
  RULE_TEXT_MAX,
  isCapacity,
  shiftChangeItem,
  teamAsIs,
  type RuleSuggestion,
  type ShiftChangeSuggestion,
  type TeamSuggestion,
} from './schemas';

/**
 * Mila in one line above the planning board: what she is doing, "Alles toevoegen" for her teams
 * and shift changes, asking her for teams and shifts or to divide the volunteers, the rules she
 * respects, and a line to tell her something about the volunteers (it becomes rules to check).
 */
export function PlanningMilaBar({
  event,
  planning,
  state,
  rules,
  teams,
  changes,
  capacityOf,
  noteRules,
  rulesRequested,
}: {
  event: Event;
  planning: Planning;
  state: AiEventState;
  rules: PlanningRule[];
  teams: TeamSuggestion[];
  changes: ShiftChangeSuggestion[];
  /** A change's capacity as typed on its card. */
  capacityOf: (change: ShiftChangeSuggestion) => string;
  noteRules: RuleSuggestion[];
  /** "Bekijk voorstellen" when only rules from notes wait: the Regels dialog is open. */
  rulesRequested: boolean;
}) {
  const t = useTranslations('mila.planning');
  const tCommon = useTranslations('mila.common');
  const feedback = useActionFeedback();
  const eventId = event.id;
  const [askOpen, setAskOpen] = useState(false);
  const [rulesOpenedHere, setRulesOpenedHere] = useState(false);
  // Closing it takes the link's parameter away again; the page may be kept from an earlier visit.
  const router = useRouter();
  const pathname = usePathname();
  const setRulesOpen = (open: boolean) => {
    setRulesOpenedHere(open);
    if (!open && rulesRequested) router.replace(pathname, { scroll: false });
  };
  const [text, setText] = useState('');
  const [draftOpen, setDraftOpen] = useState(false);
  const [draft, setDraft] = useState<RuleDraftResult | null>(null);
  const nothingOpenId = useId();

  // The two can run at the same time: one status for the bar, each its own for its button.
  const run = milaRunStatus(state.runs, ['shift_suggestions', 'allocation']);
  const suggesting = milaRunStatus(state.runs, ['shift_suggestions']).status === 'thinking';
  const allocating = milaRunStatus(state.runs, ['allocation']).status === 'thinking';

  const allocate = useAction(requestAllocation.bind(null, eventId), feedback);
  const addTeams = useAction(acceptTeamSuggestions.bind(null, eventId), feedback);
  const addChanges = useAction(acceptShiftChanges.bind(null, eventId), feedback);
  const read = useAction(draftRules.bind(null, eventId), {
    onExecute: () => {
      setDraft(null);
      setDraftOpen(true);
    },
    onSuccess: ({ data }) => {
      if (data) setDraft(data);
      setText('');
    },
    onError: (args) => {
      setDraftOpen(false);
      feedback.onError(args);
    },
  });

  const count = teams.length + changes.length;
  const openPlaces = planning.shifts.reduce(
    (sum, shift) => sum + Math.max(0, shift.capacity - shift.assignedCount),
    0,
  );

  const name = MILA_NAME;
  const message = planningBarMessage({
    suggesting,
    allocating,
    count,
    hasTeams: planning.teams.length > 0,
  });
  const detail = count > 0 ? tCommon('suggestionsDetail') : t('bar.detail');

  return (
    <>
      <MilaBar
        status={run.status}
        failureReason={run.failureReason}
        message={t(`bar.${message}`, { count })}
        detail={detail}
        actions={
          <>
            <MilaAddAll
              count={count}
              disabled={!changes.every((change) => isCapacity(Number(capacityOf(change))))}
              onAddAll={() =>
                runAll([
                  ...(teams.length > 0
                    ? [() => addTeams.executeAsync({ items: teams.map(teamAsIs) })]
                    : []),
                  ...(changes.length > 0
                    ? [
                        () =>
                          addChanges.executeAsync({
                            items: changes.map((change) =>
                              shiftChangeItem(change, Number(capacityOf(change))),
                            ),
                          }),
                      ]
                    : []),
                ])
              }
            />
            <Button
              size="sm"
              variant={planning.teams.length === 0 && count === 0 ? 'mila' : 'mila-soft'}
              disabled={suggesting}
              onClick={() => setAskOpen(true)}
            >
              <Sparkles aria-hidden />
              {t('bar.suggestShifts')}
            </Button>
            {planning.shifts.length > 0 && (
              <>
                <Button
                  size="sm"
                  variant="mila-soft"
                  disabled={allocating || allocate.isPending || openPlaces === 0}
                  aria-describedby={openPlaces === 0 ? nothingOpenId : undefined}
                  onClick={() => allocate.execute()}
                >
                  <Shuffle aria-hidden />
                  {t('bar.allocate', { name })}
                </Button>
                {/* Said out loud: a tooltip on a disabled button never shows. */}
                {openPlaces === 0 && (
                  <span id={nothingOpenId} className="text-xs text-mila-ink/75">
                    {t('bar.nothingOpen')}
                  </span>
                )}
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => setRulesOpen(true)}>
              <ListChecks aria-hidden />
              {t('bar.rules', { count: rules.length })}
              {noteRules.length > 0 && (
                <Badge variant="new">{t('bar.rulesNew', { count: noteRules.length })}</Badge>
              )}
            </Button>
          </>
        }
      >
        {planning.applications.length > 0 && (
          <MilaInput
            value={text}
            onValueChange={setText}
            onSend={(value) => read.execute({ text: value })}
            placeholder={t('bar.tellPlaceholder', { name })}
            sendLabel={t('bar.tellSend', { name })}
            disabled={read.isPending}
            maxLength={RULE_TEXT_MAX}
            inputClassName="h-9 bg-card"
          />
        )}
      </MilaBar>

      <AskShiftsDialog eventId={eventId} open={askOpen} onOpenChange={setAskOpen} pending={count} />
      <RulesDialog
        eventId={eventId}
        open={rulesOpenedHere || rulesRequested}
        onOpenChange={setRulesOpen}
        rules={rules}
        noteRules={noteRules}
        planning={planning}
      />
      <RuleDraftDialog
        eventId={eventId}
        open={draftOpen}
        onOpenChange={setDraftOpen}
        reading={read.isPending}
        result={draft}
      />
    </>
  );
}
