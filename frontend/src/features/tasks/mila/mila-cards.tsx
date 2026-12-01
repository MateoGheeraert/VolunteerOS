'use client';

import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import {
  MilaBadge,
  MilaBubble,
  MilaDecisionButtons,
  MilaInput,
  MilaProposal,
} from '@/components/mila';
import { Button } from '@/components/ui/button';
import { Citations } from '@/features/ai/citations';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { acceptEventUpdate, answerQuestion } from '@/server/ai/actions';
import { useActionFeedback } from '../tasks-context';
import { ANSWER_MAX, type EventUpdateSuggestion, type QuestionSuggestion } from './schemas';

/** Her questions and the empty event fields she can fill in: above the tasks, to decide on. */
export function MilaTaskCards({
  eventId,
  questions,
  updates,
}: {
  eventId: string;
  questions: QuestionSuggestion[];
  updates: EventUpdateSuggestion[];
}) {
  if (questions.length === 0 && updates.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3">
      {questions.map((suggestion) => (
        <QuestionCard key={suggestion.id} eventId={eventId} suggestion={suggestion} />
      ))}
      {updates.map((suggestion) => (
        <EventUpdateCard key={suggestion.id} eventId={eventId} suggestion={suggestion} />
      ))}
    </ul>
  );
}

function QuestionCard({
  eventId,
  suggestion,
}: {
  eventId: string;
  suggestion: QuestionSuggestion;
}) {
  const t = useTranslations('mila');
  const feedback = useActionFeedback();
  const answer = useAction(answerQuestion.bind(null, eventId, suggestion.id), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);
  const [text, setText] = useState('');
  const busy = answer.isPending || reject.isPending;

  return (
    <MilaBubble asListItem message={suggestion.title} detail={suggestion.explanation}>
      {suggestion.payload.options.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestion.payload.options.map((option) => (
            <Button
              key={option}
              size="sm"
              variant="mila-soft"
              disabled={busy}
              onClick={() => answer.execute({ text: option })}
            >
              {option}
            </Button>
          ))}
        </div>
      )}
      <MilaInput
        value={text}
        onValueChange={setText}
        onSend={(value) => answer.execute({ text: value })}
        placeholder={t('tasks.answerPlaceholder')}
        sendLabel={t('common.send')}
        disabled={busy}
        maxLength={ANSWER_MAX}
      />
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        disabled={busy}
        onClick={() => reject.execute()}
      >
        {t('tasks.skip')}
      </Button>
    </MilaBubble>
  );
}

function EventUpdateCard({
  eventId,
  suggestion,
}: {
  eventId: string;
  suggestion: EventUpdateSuggestion;
}) {
  const t = useTranslations('mila.tasks');
  const titleId = useId();
  const feedback = useActionFeedback();
  const accept = useAction(acceptEventUpdate.bind(null, eventId, suggestion.id), feedback);
  const reject = useRejectSuggestion(eventId, suggestion.id);

  return (
    <MilaProposal as="li" className="flex flex-col gap-2 p-4">
      <MilaBadge className="self-start" />
      <p id={titleId} className="text-sm font-bold text-mila">
        {t('fillIn', { field: t(`eventField.${suggestion.payload.field}`) })}
      </p>
      <p className="font-bold whitespace-pre-line">{suggestion.payload.value}</p>
      <p className="text-sm text-mila-ink">{suggestion.explanation}</p>
      <Citations citations={suggestion.citations} />
      <MilaDecisionButtons
        kind="change"
        describedBy={titleId}
        onAccept={() => accept.executeAsync({ value: suggestion.payload.value })}
        onReject={reject.executeAsync}
      />
    </MilaProposal>
  );
}
