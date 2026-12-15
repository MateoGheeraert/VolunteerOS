'use client';

import { ArrowRight } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId } from 'react';
import type { AiSuggestion, Label, MilaProposalBlock } from '@/api/generated/types.gen';
import {
  MILA_NAME,
  MILA_PROPOSALS_QUERY,
  MilaDecisionButtons,
  MilaFailure,
  MilaProposal,
  MilaThinking,
} from '@/components/mila';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import {
  budgetLineAsIsItem,
  type BudgetLineSuggestion,
  type PickableNow,
} from '@/features/budget/mila/schemas';
import {
  shiftChangeItem,
  teamAsIs,
  type ShiftChangeSuggestion,
  type TeamSuggestion,
} from '@/features/planning/mila/schemas';
import { asIsPromoItem, type PromoAction } from '@/features/promotion/schemas';
import {
  asIsItem,
  type EventUpdateSuggestion,
  type QuestionSuggestion,
  type TaskSuggestion,
} from '@/features/tasks/mila/schemas';
import { useActionFeedback } from '@/features/tasks/tasks-context';
import {
  acceptBudgetLinesAsIs,
  acceptEventUpdate,
  acceptTaskSuggestionsAsIs,
  answerQuestion,
} from '@/server/ai/actions';
import { acceptShiftChanges, acceptTeamSuggestions } from '@/server/ai/planning-actions';
import { acceptPromoActionsAsIs } from '@/server/promotion/actions';
import { ChangeBlock } from './change-block';
import { blockFeature, blockPage, decidedLabel, dropReason } from './chat-view';
import { ProposalDetails } from './proposal-details';

/**
 * The proposals of a run she started from the chat (docs/info.md §7.13 "Acting: proposals"):
 * busy while the run works, then each proposal with all it adds (ProposalDetails) and the usual
 * buttons, accepted as proposed. They
 * are the page's own proposals too, so deciding here or there is the same; a proposal that needs
 * more than a click (a budget line without an amount, a question without options) links to its
 * page instead.
 */
export function ProposalBlock({
  eventId,
  block,
  labels,
  pickable,
}: {
  eventId: string;
  block: MilaProposalBlock;
  labels: Label[];
  /** The suppliers and tasks a budget line may still link to, as on the budget page. */
  pickable: PickableNow;
}) {
  const t = useTranslations('mila.chat.proposals');
  const feature = blockFeature(block.run.feature);
  // The changes she proposed herself in that answer (card 152).
  if (block.run.feature === 'mila_chat') return <ChangeBlock eventId={eventId} block={block} />;
  if (!feature) return null;
  const page = `/events/${eventId}/${blockPage[feature]}?${MILA_PROPOSALS_QUERY}`;

  return (
    <section
      aria-label={t(`title.${feature}`)}
      className="mt-3 flex flex-col gap-2 rounded-card border border-border bg-card p-3"
    >
      <h3 className="text-sm font-bold text-mila-ink">{t(`title.${feature}`)}</h3>
      {block.run.status === 'queued' || block.run.status === 'running' ? (
        <MilaThinking>{t('busy', { name: MILA_NAME })}</MilaThinking>
      ) : block.run.status === 'failed' ? (
        <p className="text-sm">
          <MilaFailure reason={block.run.failureReason} />
        </p>
      ) : block.proposals.length === 0 ? (
        block.run.dropped.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {block.proposals.map((proposal) => (
            <li key={proposal.id}>
              <Proposal
                eventId={eventId}
                proposal={proposal}
                page={page}
                labels={labels}
                pickable={pickable}
              />
            </li>
          ))}
        </ul>
      )}
      {block.run.status === 'succeeded' && <Dropped items={block.run.dropped} />}
      <Button variant="ghost" size="sm" className="self-start" asChild>
        <Link href={page}>
          {t(`open.${feature}`)}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </section>
  );
}

/** What the run left out and why ("Tent huren: bestaat al"), so nothing goes missing unsaid. */
function Dropped({ items }: { items: MilaProposalBlock['run']['dropped'] }) {
  const t = useTranslations('mila.chat.proposals');
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted/60 px-3 py-2 text-sm">
      <p className="font-bold text-mila-ink">{t('droppedTitle', { count: items.length })}</p>
      <ul className="flex flex-col gap-0.5 text-muted-foreground">
        {items.map((item, index) => (
          <li key={`${item.title}-${index}`}>
            <span className="font-semibold text-foreground">{item.title}</span>:{' '}
            {t(`dropReason.${dropReason(item.reason)}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One proposal: what it is and why, and the decision on it, or what became of it. */
function Proposal({
  eventId,
  proposal,
  page,
  labels,
  pickable,
}: {
  eventId: string;
  proposal: AiSuggestion;
  page: string;
  labels: Label[];
  pickable: PickableNow;
}) {
  const t = useTranslations('mila.chat.proposals');
  const titleId = useId();
  const decided = decidedLabel(proposal.status);

  return (
    <MilaProposal className="flex flex-col gap-1.5 p-3">
      <div className="flex items-start justify-between gap-2">
        <p id={titleId} className="font-bold">
          {proposal.title}
        </p>
        {decided && <Badge variant="secondary">{t(`status.${decided}`)}</Badge>}
      </div>
      <ProposalDetails proposal={proposal} labels={labels} />
      {!decided && (
        <Decision
          eventId={eventId}
          proposal={proposal}
          page={page}
          labels={labels}
          pickable={pickable}
          describedBy={titleId}
        />
      )}
    </MilaProposal>
  );
}

function Decision({
  eventId,
  proposal,
  page,
  labels,
  pickable,
  describedBy,
}: {
  eventId: string;
  proposal: AiSuggestion;
  page: string;
  labels: Label[];
  pickable: PickableNow;
  describedBy: string;
}) {
  const t = useTranslations('mila.chat.proposals');
  const reject = useRejectSuggestion(eventId, proposal.id);
  const onPage = (
    <Button variant="mila-soft" size="sm" className="self-start" asChild>
      <Link href={page}>{t('decideOnPage')}</Link>
    </Button>
  );

  switch (proposal.kind) {
    case 'task_suggestion':
      return (
        <AcceptTask
          eventId={eventId}
          proposal={proposal}
          labels={labels}
          describedBy={describedBy}
        />
      );
    case 'update_event':
      return <AcceptUpdate eventId={eventId} proposal={proposal} describedBy={describedBy} />;
    case 'question':
      return proposal.payload.options.length > 0 ? (
        <Answer eventId={eventId} proposal={proposal} />
      ) : (
        onPage
      );
    case 'team_suggestion':
      return <AcceptTeam eventId={eventId} proposal={proposal} describedBy={describedBy} />;
    case 'shift_change':
      return <AcceptShiftChange eventId={eventId} proposal={proposal} describedBy={describedBy} />;
    case 'budget_line':
      return proposal.payload.estimate || proposal.payload.actualCents ? (
        <AcceptBudgetLine
          eventId={eventId}
          proposal={proposal}
          labels={labels}
          pickable={pickable}
          describedBy={describedBy}
        />
      ) : (
        onPage
      );
    case 'promo_action':
      return <AcceptPromo eventId={eventId} proposal={proposal} describedBy={describedBy} />;
    case 'budget_insight':
      // Information only: nothing to accept, "Verbergen" is on the budget page.
      return null;
    default:
      return (
        <div className="flex flex-wrap gap-1.5">
          {onPage}
          <Button variant="ghost" size="sm" onClick={() => reject.execute()}>
            {t('skip')}
          </Button>
        </div>
      );
  }
}

function AcceptTask(props: {
  eventId: string;
  proposal: TaskSuggestion;
  labels: Label[];
  describedBy: string;
}) {
  const accept = useAction(
    acceptTaskSuggestionsAsIs.bind(null, props.eventId),
    useActionFeedback(),
  );
  return (
    <Buttons
      {...props}
      kind="new"
      // As on the task page: a label deleted since is left off.
      onAccept={() => accept.executeAsync({ items: [asIsItem(props.proposal, props.labels)] })}
    />
  );
}

function AcceptUpdate(props: {
  eventId: string;
  proposal: EventUpdateSuggestion;
  describedBy: string;
}) {
  const accept = useAction(
    acceptEventUpdate.bind(null, props.eventId, props.proposal.id),
    useActionFeedback(),
  );
  return (
    <Buttons
      {...props}
      kind="change"
      onAccept={() => accept.executeAsync({ value: props.proposal.payload.value })}
    />
  );
}

function AcceptTeam(props: { eventId: string; proposal: TeamSuggestion; describedBy: string }) {
  const accept = useAction(acceptTeamSuggestions.bind(null, props.eventId), useActionFeedback());
  return (
    <Buttons
      {...props}
      kind="new"
      onAccept={() => accept.executeAsync({ items: [teamAsIs(props.proposal)] })}
    />
  );
}

function AcceptShiftChange(props: {
  eventId: string;
  proposal: ShiftChangeSuggestion;
  describedBy: string;
}) {
  const accept = useAction(acceptShiftChanges.bind(null, props.eventId), useActionFeedback());
  return (
    <Buttons
      {...props}
      // As on the planning board: an extra shift is new, another capacity a change.
      kind={props.proposal.payload.type === 'add_shift' ? 'new' : 'change'}
      onAccept={() => accept.executeAsync({ items: [shiftChangeItem(props.proposal)] })}
    />
  );
}

function AcceptBudgetLine(props: {
  eventId: string;
  proposal: BudgetLineSuggestion;
  labels: Label[];
  pickable: PickableNow;
  describedBy: string;
}) {
  const accept = useAction(acceptBudgetLinesAsIs.bind(null, props.eventId), useActionFeedback());
  return (
    <Buttons
      {...props}
      kind="new"
      onAccept={() => {
        // As on the budget page: a label, supplier or task gone since is left off.
        const item = budgetLineAsIsItem(props.proposal, props.labels, props.pickable);
        return item ? accept.executeAsync({ items: [item] }) : undefined;
      }}
    />
  );
}

function AcceptPromo(props: { eventId: string; proposal: PromoAction; describedBy: string }) {
  const accept = useAction(acceptPromoActionsAsIs.bind(null, props.eventId), useActionFeedback());
  return (
    <Buttons
      {...props}
      kind="new"
      // As "Alles toevoegen" on the promotion page: with its budget line when it costs something.
      onAccept={() => accept.executeAsync({ items: [asIsPromoItem(props.proposal, true)] })}
    />
  );
}

/** "Toevoegen" or "Overnemen", and "Niet nodig". */
function Buttons({
  eventId,
  proposal,
  describedBy,
  kind,
  onAccept,
}: {
  eventId: string;
  proposal: AiSuggestion;
  describedBy: string;
  kind: 'new' | 'change';
  onAccept: () => unknown;
}) {
  const reject = useRejectSuggestion(eventId, proposal.id);
  return (
    <MilaDecisionButtons
      kind={kind}
      onAccept={onAccept}
      onReject={() => reject.executeAsync()}
      describedBy={describedBy}
    />
  );
}

/** A question with options: one button per option, and "Overslaan". */
function Answer({ eventId, proposal }: { eventId: string; proposal: QuestionSuggestion }) {
  const t = useTranslations('mila.chat.proposals');
  const feedback = useActionFeedback();
  const answer = useAction(answerQuestion.bind(null, eventId, proposal.id), feedback);
  const reject = useRejectSuggestion(eventId, proposal.id);
  const busy = answer.isPending || reject.isPending;
  return (
    <div className="flex flex-wrap gap-1.5">
      {proposal.payload.options.map((option) => (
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
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => reject.execute()}>
        {t('skip')}
      </Button>
    </div>
  );
}
