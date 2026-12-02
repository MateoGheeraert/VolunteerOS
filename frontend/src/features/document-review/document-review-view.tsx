'use client';

import { ChevronDown, FileText, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAction } from 'next-safe-action/hooks';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import type { AiCitation, DocumentProposal, DocumentReview } from '@/api/generated/types.gen';
import { FormError } from '@/components/form-error';
import { MilaBar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { useAiLive } from '@/features/ai/use-ai-live';
import { cn } from '@/lib/utils';
import { finishDocumentReview, readDocumentsAgain } from '@/server/ai/document-review-actions';
import { ProposalContent } from './proposal-content';
import { bySection, phaseOf, type Section } from './review';

/**
 * "Voorstellen uit je documenten": everything Mila read in the event's documents on one page, all
 * switched on. One button adds what is on; the rest is rejected for good (docs/info.md §7.12).
 * Nothing is edited here: that is for the event's own pages.
 */
export function DocumentReviewView({
  eventId,
  review,
}: {
  eventId: string;
  review: DocumentReview;
}) {
  const t = useTranslations('documentReview');
  const router = useRouter();
  useAiLive(eventId);
  // What the organizer switched off. Not kept: coming back, everything is on again.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const phase = phaseOf(review);
  const runId = review.run?.id;

  const again = useAction(readDocumentsAgain.bind(null, eventId), {
    onSuccess: () => router.refresh(),
  });
  const finish = useAction(finishDocumentReview.bind(null, eventId), {
    onSuccess: ({ data }) => {
      if (data) toast.success(t('finished', data));
      router.push(`/events/${eventId}`);
    },
  });

  const proposals = review.proposals;
  const kept = proposals.filter(({ id }) => !off.has(id));
  const toggle = (ids: string[], on: boolean) =>
    setOff((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  const readingAgain = (
    <Button
      variant="mila-soft"
      size="sm"
      disabled={again.isPending}
      onClick={() => again.execute()}
    >
      <RotateCcw aria-hidden />
      {t('readAgain')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-5 pb-24">
      {phase === 'reading' && (
        <MilaBar status="thinking" message={t('reading')} detail={t('readingDetail')} />
      )}
      {phase === 'failed' && (
        <MilaBar
          status="failed"
          message={t('failed')}
          failureReason={review.run?.failureReason ?? null}
          actions={readingAgain}
        />
      )}
      {phase === 'finished' && (
        <MilaBar
          message={t('alreadyFinished')}
          actions={
            <Button asChild size="sm" variant="mila-soft">
              <Link href={`/events/${eventId}`}>{t('toOverview')}</Link>
            </Button>
          }
        />
      )}
      {phase === 'choosing' && (
        <MilaBar
          message={
            proposals.length > 0 ? t('choose', { count: proposals.length }) : t('nothingFound')
          }
          detail={review.datesChanged ? t('datesChanged') : t('chooseDetail')}
          actions={review.datesChanged ? readingAgain : undefined}
        />
      )}
      <FormError message={again.result.serverError?.message} />

      <Documents review={review} />

      {phase === 'choosing' && (
        <>
          {bySection(proposals).map(({ section, proposals: inSection }) => (
            <ProposalSection
              key={section}
              section={section}
              proposals={inSection}
              all={proposals}
              off={off}
              onToggle={toggle}
            />
          ))}
          {review.leftOut > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('leftOut', { count: review.leftOut })}
            </p>
          )}
          <NotTaken notTaken={review.notTaken} />

          <div className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:left-(--sidebar-width)">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {t('summary', { kept: kept.length, total: proposals.length })}
              </p>
              <div className="flex flex-col items-end gap-1">
                <Button
                  variant="mila"
                  disabled={finish.isPending || review.datesChanged || !runId}
                  onClick={() =>
                    runId && finish.execute({ runId, accepted: kept.map(({ id }) => id) })
                  }
                >
                  {kept.length > 0 ? t('add', { count: kept.length }) : t('addNothing')}
                </Button>
                <FormError message={finish.result.serverError?.message} />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** The files Mila got, how far she read them, and what the organizer added in words. */
function Documents({ review }: { review: DocumentReview }) {
  const t = useTranslations('documentReview');
  return (
    <section className="flex flex-col gap-2 rounded-card bg-card p-4 shadow-soft">
      <h2 className="text-sm font-bold">{t('documents')}</h2>
      <ul className="flex flex-col gap-1.5 text-sm">
        {review.documents.map((document) => (
          <li key={document.uploadId} className="flex flex-wrap items-baseline gap-x-2">
            <FileText className="size-4 shrink-0 self-center text-muted-foreground" aria-hidden />
            <span className="font-semibold">{document.name}</span>
            <span className="text-muted-foreground">
              {t(`subject.${document.subject}`)} ·{' '}
              {document.state === 'cut'
                ? t('state.cut', { upTo: document.readUpTo ?? '' })
                : document.state === 'unreadable'
                  ? t(`unreadable.${document.reason ?? 'corrupt'}`)
                  : t(`state.${document.state}`)}
            </span>
          </li>
        ))}
      </ul>
      {review.context && (
        <p className="text-sm">
          <span className="font-bold">{t('context')} </span>
          {review.context}
        </p>
      )}
    </section>
  );
}

function ProposalSection({
  section,
  proposals,
  all,
  off,
  onToggle,
}: {
  section: Section;
  proposals: DocumentProposal[];
  all: readonly DocumentProposal[];
  off: ReadonlySet<string>;
  onToggle: (ids: string[], on: boolean) => void;
}) {
  const t = useTranslations('documentReview');
  const ids = proposals.map(({ id }) => id);
  const on = ids.filter((id) => !off.has(id)).length;
  const headingId = `section-${section}`;
  return (
    <details open className="group rounded-card bg-card shadow-soft">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <input
          type="checkbox"
          className="size-5 accent-mila"
          aria-labelledby={headingId}
          checked={on === ids.length}
          ref={(input) => {
            if (input) input.indeterminate = on > 0 && on < ids.length;
          }}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onToggle(ids, event.target.checked)}
        />
        <h2 id={headingId} className="flex-1 font-bold">
          {t(`section.${section}`)}
        </h2>
        <span className="text-sm text-muted-foreground">
          {t('sectionCount', { on, total: ids.length })}
        </span>
        <ChevronDown
          className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <ul className="flex flex-col border-t border-border">
        {proposals.map((proposal) => {
          const checked = !off.has(proposal.id);
          const inputId = `proposal-${proposal.id}`;
          return (
            <li
              key={proposal.id}
              className={cn(
                'flex gap-3 border-b border-border px-4 py-3 last:border-b-0',
                !checked && 'opacity-60',
              )}
            >
              <input
                id={inputId}
                type="checkbox"
                className="mt-0.5 size-5 shrink-0 accent-mila"
                checked={checked}
                onChange={(event) => onToggle([proposal.id], event.target.checked)}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <label htmlFor={inputId} className="flex cursor-pointer">
                  <ProposalContent proposal={proposal} proposals={all} off={off} />
                </label>
                <Sources citations={proposal.citations} />
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Where it comes from, with the words it is based on. */
function Sources({ citations }: { citations: AiCitation[] }) {
  const t = useTranslations('documentReview');
  if (citations.length === 0) return null;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer font-semibold text-mila-ink/80">
        {t('from', { source: citations[0]!.label })}
        {citations.length > 1 && ` ${t('andMore', { count: citations.length - 1 })}`}
      </summary>
      <ul className="mt-1 flex flex-col gap-1">
        {citations.map((citation) => (
          <li key={`${citation.id}:${citation.label}`}>
            <span className="font-semibold">{citation.label}</span>
            {citation.quote && <q className="ml-1 italic">{citation.quote}</q>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function NotTaken({ notTaken }: { notTaken: DocumentReview['notTaken'] }) {
  const t = useTranslations('documentReview');
  if (notTaken.length === 0) return null;
  return (
    <details className="rounded-card bg-card p-4 shadow-soft">
      <summary className="cursor-pointer font-bold">
        {t('notTaken', { count: notTaken.length })}
      </summary>
      <p className="mt-1 text-sm text-muted-foreground">{t('notTakenHelp')}</p>
      <ul className="mt-3 flex flex-col gap-2 text-sm">
        {notTaken.map((item, index) => (
          <li key={`${item.title}-${index}`} className="flex flex-col gap-0.5">
            <span>
              <span className="font-semibold">{item.title}</span>
              <span className="text-muted-foreground"> · {t(`reason.${item.reason}`)}</span>
            </span>
            <Sources citations={item.citations} />
          </li>
        ))}
      </ul>
    </details>
  );
}
