'use client';

import { Check, Loader2, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/form-error';
import { MilaBar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { uploadFile, UploadFailed } from '@/features/uploads/upload-file';
import type { MessageKey } from '@/i18n/keys';
import { requestTaskSuggestions } from '@/server/ai/actions';
import { startDocumentReview } from '@/server/ai/document-review-actions';
import type { PickedDocument } from './schemas';

interface Sending {
  document: PickedDocument;
  state: 'waiting' | 'sending' | 'sent' | 'failed' | 'skipped';
  progress: number;
  uploadId?: string;
  reason?: MessageKey;
}

/**
 * After the event is created: sends its documents one by one and then asks Mila to read them. A
 * file that fails waits for "Opnieuw" or "Verder zonder dit bestand".
 */
export function EventDocumentsUpload({
  eventId,
  documents,
  context,
  onDone,
}: {
  eventId: string;
  documents: PickedDocument[];
  context: string;
  /** `reviewing`: Mila is reading; false when no file was left to read. */
  onDone: (reviewing: boolean) => void;
}) {
  const t = useTranslations();
  const [files, setFiles] = useState<Sending[]>(() =>
    documents.map((document) => ({ document, state: 'waiting', progress: 0 })),
  );
  const [startError, setStartError] = useState<MessageKey | null>(null);
  const busy = useRef(false);
  const finished = useRef(false);

  const change = (key: string, patch: Partial<Sending>) =>
    setFiles((list) =>
      list.map((item) => (item.document.key === key ? { ...item, ...patch } : item)),
    );

  const finish = (reviewing: boolean) => {
    finished.current = true;
    onDone(reviewing);
  };

  /** Without documents to read, the event goes on as one without: Mila looks for its tasks. */
  const withoutDocuments = async () => {
    await requestTaskSuggestions.bind(null, eventId)();
    finish(false);
  };

  const start = async () => {
    setStartError(null);
    const sources = files.flatMap(({ uploadId, document: { subject } }) =>
      uploadId && subject ? [{ uploadId, subject }] : [],
    );
    if (sources.length === 0) {
      await withoutDocuments();
      return;
    }
    const result = await startDocumentReview.bind(null, eventId)({ context, sources });
    if (result?.serverError) setStartError(result.serverError.message);
    else finish(true);
  };

  // One thing at a time: the next file that waits, and Mila once none does.
  useEffect(() => {
    if (busy.current || finished.current || startError) return;
    const next = files.find(({ state }) => state === 'waiting');
    const open = files.some(({ state }) => state === 'sending' || state === 'failed');
    if (!next && open) return;
    busy.current = true;
    const work = async () => {
      if (!next) {
        await start();
        return;
      }
      const { key, file } = next.document;
      change(key, { state: 'sending', progress: 0, reason: undefined });
      try {
        const uploadId = await uploadFile({
          eventId,
          file,
          onProgress: (progress) => change(key, { progress }),
        });
        change(key, { state: 'sent', progress: 1, uploadId });
      } catch (error) {
        change(key, {
          state: 'failed',
          reason: error instanceof UploadFailed ? error.reason : 'common.genericError',
        });
      }
    };
    void work().finally(() => {
      busy.current = false;
      // Lets the effect look again, now that nothing is busy.
      setFiles((list) => [...list]);
    });
    // `start` reads `files`, which the effect already follows.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [files, startError, eventId]);

  return (
    <div className="flex flex-col gap-4">
      <MilaBar
        status="thinking"
        message={t('eventDocuments.sendingTitle')}
        detail={t('eventDocuments.sendingBody')}
      />
      <ul className="flex flex-col gap-2" aria-live="polite">
        {files.map(({ document, state, progress, reason }) => (
          <li
            key={document.key}
            className="flex flex-col gap-2 rounded-xl border border-border p-3 text-sm"
          >
            <div className="flex items-center gap-2">
              {state === 'sent' ? (
                <Check className="size-4 text-status-ok" aria-hidden />
              ) : state === 'sending' ? (
                <Loader2 className="size-4 animate-spin text-mila-ink" aria-hidden />
              ) : null}
              <span className="min-w-0 flex-1 truncate font-semibold">{document.file.name}</span>
              <span className="text-xs text-muted-foreground">
                {t(`eventDocuments.state.${state}`)}
              </span>
            </div>
            {state === 'sending' && (
              <progress
                className="h-1.5 w-full"
                aria-label={t('files.uploading', { name: document.file.name })}
                max={100}
                value={Math.round(progress * 100)}
              />
            )}
            {state === 'failed' && (
              <>
                <p className="font-semibold text-status-bad">
                  {t('files.couldNotUpload', {
                    name: document.file.name,
                    reason: t(reason ?? 'common.genericError'),
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => change(document.key, { state: 'waiting' })}
                  >
                    <RotateCcw aria-hidden />
                    {t('eventDocuments.retry')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => change(document.key, { state: 'skipped' })}
                  >
                    {t('eventDocuments.skip')}
                  </Button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <FormError message={startError} />
      {startError && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setStartError(null)}>{t('eventDocuments.retry')}</Button>
          <Button variant="ghost" onClick={() => void withoutDocuments()}>
            {t('eventDocuments.toEvent')}
          </Button>
        </div>
      )}
    </div>
  );
}
