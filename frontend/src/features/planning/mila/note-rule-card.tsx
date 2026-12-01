'use client';

import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { MilaAddAll, MilaBadge, MilaDecisionButtons, MilaProposal } from '@/components/mila';
import { Citations } from '@/features/ai/citations';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import { acceptNoteRules } from '@/server/ai/planning-actions';
import { noteRuleChoice, noteRuleItem, type NoteRuleChoice } from './proposals';
import { PersonPick, RuleStrength, ScopeSelect, useRuleText } from './rule-parts';
import type { RuleSuggestion } from './schemas';

/**
 * The rules Mila read in the volunteers' notes, to keep (after picking who and for how long) or
 * not; all at once as they are set. Ones where it isn't clear who is meant wait for a choice.
 */
export function NoteRules({
  eventId,
  suggestions,
}: {
  eventId: string;
  suggestions: RuleSuggestion[];
}) {
  const t = useTranslations('mila.planning.rules');
  const feedback = useActionFeedback();
  const addAll = useAction(acceptNoteRules.bind(null, eventId), feedback);
  const [choices, setChoices] = useState<Record<string, NoteRuleChoice>>({});
  const choiceOf = (suggestion: RuleSuggestion) =>
    choices[suggestion.id] ?? noteRuleChoice(suggestion);
  const items = suggestions
    .map((suggestion) => noteRuleItem(suggestion, choiceOf(suggestion)))
    .filter((item) => item !== null);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-mila-ink">
          {t('fromNotesTitle', { count: suggestions.length })}
        </h3>
        <MilaAddAll count={items.length} onAddAll={() => addAll.executeAsync({ items })} />
      </div>
      <ul className="flex flex-col gap-3">
        {suggestions.map((suggestion) => (
          <RuleCard
            key={suggestion.id}
            eventId={eventId}
            suggestion={suggestion}
            choice={choiceOf(suggestion)}
            disabled={addAll.isPending}
            onChoice={(choice) =>
              setChoices((current) => ({ ...current, [suggestion.id]: choice }))
            }
          />
        ))}
      </ul>
    </section>
  );
}

function RuleCard({
  eventId,
  suggestion,
  choice,
  onChoice,
  disabled,
}: {
  eventId: string;
  suggestion: RuleSuggestion;
  choice: NoteRuleChoice;
  onChoice: (choice: NoteRuleChoice) => void;
  disabled: boolean;
}) {
  const t = useTranslations('mila.planning.cards');
  const ruleText = useRuleText();
  const titleId = useId();
  const feedback = useActionFeedback();
  const { payload } = suggestion;
  const accept = useAction(acceptNoteRules.bind(null, eventId), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);
  const busy = disabled || accept.isPending || reject.isPending;
  const item = noteRuleItem(suggestion, choice);
  const otherName =
    payload.other?.candidates.find((c) => c.volunteerId === choice.otherId)?.name ??
    payload.other?.name;

  return (
    <MilaProposal as="li" className="flex flex-col gap-3 p-4">
      <MilaBadge className="self-start" />
      <div className="flex flex-wrap items-center gap-2">
        <span id={titleId}>
          <span className="font-bold">{payload.person.name}</span>{' '}
          <span>{ruleText({ ...payload, otherName })}</span>
        </span>
        {payload.other && !payload.other.volunteerId && (
          <PersonPick
            pick={payload.other}
            value={choice.otherId}
            onChange={(otherId) => onChoice({ ...choice, otherId })}
            disabled={busy}
          />
        )}
        <RuleStrength kind={payload.kind} />
        <span className="ml-auto">
          <ScopeSelect
            value={choice.scope}
            onChange={(scope) => onChoice({ ...choice, scope })}
            disabled={busy}
          />
        </span>
      </div>
      <p className="text-sm text-mila-ink">
        {t('fromNote', { name: payload.person.name, quote: payload.quote })}
      </p>
      <Citations citations={suggestion.citations} />
      <MilaDecisionButtons
        kind="new"
        describedBy={titleId}
        disabled={disabled}
        acceptDisabled={!item}
        onAccept={() => item && accept.executeAsync({ items: [item] })}
        onReject={reject.executeAsync}
      />
    </MilaProposal>
  );
}
