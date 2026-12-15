'use client';

import { ArrowRight, Check, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId } from 'react';
import { toast } from 'sonner';
import type { AiSuggestion, MilaProposalBlock } from '@/api/generated/types.gen';
import { MilaDecisionButtons, MilaProposal } from '@/components/mila';
import { useBusy } from '@/components/mila/use-busy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRejectSuggestion } from '@/features/ai/use-reject-suggestion';
import { acceptChange } from '@/server/ai/actions';
import { changeHref, changeStatus, isLongText } from './chat-view';

type Change = Extract<AiSuggestion, { kind: 'item_change' }>;

const isChange = (proposal: AiSuggestion): proposal is Change => proposal.kind === 'item_change';

/**
 * The changes Mila proposed herself in one answer (docs/info.md §7.13 "Changing items"): each
 * field as old → new, a removal in red with what goes with it, and the decision. They show only
 * here, not on the item's page. "Alles wijzigen" takes every open change but never a removal.
 */
export function ChangeBlock({ eventId, block }: { eventId: string; block: MilaProposalBlock }) {
  const t = useTranslations('mila.chat.proposals');
  const tAll = useTranslations();
  const router = useRouter();
  const [busy, run] = useBusy();
  const changes = block.proposals.filter(isChange);
  const applicable = changes.filter((c) => c.status === 'pending' && c.payload.op !== 'delete');
  const hasOpenDelete = changes.some((c) => c.status === 'pending' && c.payload.op === 'delete');
  if (changes.length === 0) return null;

  const applyAll = async () => {
    let outdated = false;
    for (const change of applicable) {
      const result = await acceptChange(eventId, change.id);
      if (result?.data?.outcome === 'outdated') outdated = true;
      // A refused value or a taken name leaves the change open: say why, once per change.
      if (result?.serverError) toast.error(tAll(result.serverError.message));
    }
    if (outdated) toast.message(t('changes.outdatedToast'));
    router.refresh();
  };

  return (
    <section
      aria-label={t('title.mila_chat')}
      className="mt-3 flex flex-col gap-2 rounded-card border border-border bg-card p-3"
    >
      <h3 className="text-sm font-bold text-mila-ink">{t('title.mila_chat')}</h3>
      <ul className="flex flex-col gap-2">
        {changes.map((change) => (
          <li key={change.id}>
            <ChangeProposal eventId={eventId} change={change} disabled={busy} />
          </li>
        ))}
      </ul>
      {applicable.length >= 2 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="mila" disabled={busy} onClick={() => run(applyAll)}>
            <Check aria-hidden />
            {t('changes.applyAll')}
          </Button>
          {hasOpenDelete && (
            <span className="text-xs text-muted-foreground">
              {t('changes.applyAllSkipsDeletes')}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function ChangeProposal({
  eventId,
  change,
  disabled,
}: {
  eventId: string;
  change: Change;
  disabled: boolean;
}) {
  const t = useTranslations('mila.chat.proposals');
  const titleId = useId();
  const { payload } = change;
  const status = changeStatus(change.status);
  const href = changeHref(eventId, payload);
  const removal = payload.op === 'delete';

  return (
    <MilaProposal
      className={
        removal
          ? 'flex flex-col gap-1.5 border-destructive/40 bg-destructive/5 p-3'
          : 'flex flex-col gap-1.5 p-3'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <p id={titleId} className={removal ? 'font-bold text-destructive' : 'font-bold'}>
          {change.title}
        </p>
        {status && (
          <Badge variant="secondary">
            {status === 'accepted' ? t(`changes.done.${payload.op}`) : t(`status.${status}`)}
          </Badge>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{change.explanation}</p>
      {payload.changes.length > 0 && (
        <dl className="flex flex-col gap-1 text-sm">
          {payload.changes.map((field) => (
            <div key={field.field} className="flex flex-col gap-0.5">
              <dt className="font-semibold">{field.label}</dt>
              <dd>
                {isLongText(field) ? (
                  <>
                    <p className="whitespace-pre-line">{field.toText}</p>
                    {payload.op === 'update' && (
                      <details className="text-muted-foreground">
                        <summary className="cursor-pointer text-xs">
                          {t('changes.showPrevious')}
                        </summary>
                        <p className="whitespace-pre-line">{field.fromText}</p>
                      </details>
                    )}
                  </>
                ) : payload.op === 'update' ? (
                  <span>
                    <span className="text-muted-foreground line-through">{field.fromText}</span>
                    {' → '}
                    <span className="font-semibold">{field.toText}</span>
                  </span>
                ) : (
                  field.toText
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {payload.notes.length > 0 && (
        <ul className={removal ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
          {payload.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {status === 'outdated' && payload.outdated && (
        <p className="text-sm text-muted-foreground">
          {payload.outdated.length === 0
            ? t('changes.outdatedGone')
            : t('changes.outdated', { fields: payload.outdated.join(', ').toLowerCase() })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {!status && (
          <Decision eventId={eventId} change={change} describedBy={titleId} disabled={disabled} />
        )}
        {href && !(removal && status === 'accepted') && (
          <Button variant="ghost" size="sm" asChild>
            <Link href={href}>
              {t('changes.openItem')}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        )}
      </div>
    </MilaProposal>
  );
}

function Decision({
  eventId,
  change,
  describedBy,
  disabled,
}: {
  eventId: string;
  change: Change;
  describedBy: string;
  disabled: boolean;
}) {
  const t = useTranslations('mila.chat.proposals');
  const tCommon = useTranslations('mila.common');
  const tAll = useTranslations();
  const router = useRouter();
  const reject = useRejectSuggestion(eventId, change.id);
  const [busy, run] = useBusy();

  const accept = async () => {
    const result = await acceptChange(eventId, change.id);
    if (result?.data?.outcome === 'outdated') toast.message(t('changes.outdatedToast'));
    else if (result?.serverError) toast.error(tAll(result.serverError.message));
    router.refresh();
  };

  if (change.payload.op === 'delete') {
    // The proposal is the confirmation: no second dialog, but unmistakably a removal.
    return (
      <>
        <Button
          size="sm"
          variant="destructive"
          disabled={disabled || busy}
          aria-describedby={describedBy}
          onClick={() => run(accept)}
        >
          <Trash2 aria-hidden />
          {t('changes.delete')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || busy}
          onClick={() => run(() => reject.executeAsync())}
        >
          {tCommon('notNeeded')}
        </Button>
      </>
    );
  }
  return (
    <MilaDecisionButtons
      kind={change.payload.op === 'create' ? 'new' : 'change'}
      onAccept={accept}
      onReject={() => reject.executeAsync()}
      disabled={disabled}
      describedBy={describedBy}
    />
  );
}
