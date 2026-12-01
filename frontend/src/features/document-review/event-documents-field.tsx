'use client';

import { Upload as UploadIcon, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import { MilaAvatar } from '@/components/mila';
import { Button } from '@/components/ui/button';
import { FieldDescription, FieldLabel } from '@/components/ui/field';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { FileTypeIcon } from '@/features/uploads/files-panel';
import { formatBytes, mimeTypeOf } from '@/features/uploads/schemas';
import { cn } from '@/lib/utils';
import {
  addDocuments,
  DOCUMENT_ACCEPT,
  MAX_CONTEXT,
  MAX_DOCUMENTS,
  type PickedDocument,
  type SourceSubject,
} from './schemas';

/**
 * "Documenten voor Mila" in the new-event form: files she sets the event up from, which event each
 * describes, and anything else she should know. They are sent once the event exists.
 */
export function EventDocumentsField({
  documents,
  onDocumentsChange,
  context,
  onContextChange,
  showMissing,
}: {
  documents: PickedDocument[];
  onDocumentsChange: (documents: PickedDocument[]) => void;
  context: string;
  onContextChange: (context: string) => void;
  /** After a first try to create the event: point out the files without a choice. */
  showMissing: boolean;
}) {
  const t = useTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const add = (files: File[]) => {
    const added = addDocuments(documents, files);
    for (const { name, reason } of added.refused) {
      toast.error(t('files.couldNotUpload', { name, reason: t(reason) }));
    }
    onDocumentsChange(added.documents);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    add([...event.dataTransfer.files]);
  };

  return (
    <section
      aria-labelledby="documents-title"
      className="flex flex-col gap-4 rounded-card border border-mila-tint-strong/60 bg-mila-tint p-4"
    >
      <div className="flex items-start gap-3">
        <MilaAvatar size="sm" />
        <div className="flex flex-col gap-1">
          <h2 id="documents-title" className="text-base font-bold text-mila-ink">
            {t('eventDocuments.title')}
          </h2>
          <p className="text-sm text-mila-ink/80">{t('eventDocuments.body')}</p>
        </div>
      </div>

      {documents.length > 0 && (
        <ul className="flex flex-col gap-2">
          {documents.map((document) => {
            const missing = showMissing && !document.subject;
            return (
              <li
                key={document.key}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-card p-3"
              >
                <FileTypeIcon mimeType={mimeTypeOf(document.file.name) ?? ''} />
                <span className="flex min-w-0 flex-1 basis-40 flex-col">
                  <span className="truncate text-sm font-semibold">{document.file.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatBytes(document.file.size)}
                  </span>
                </span>
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <NativeSelect
                    aria-label={t('eventDocuments.subjectOf', { name: document.file.name })}
                    aria-invalid={missing}
                    value={document.subject}
                    onChange={(event) =>
                      onDocumentsChange(
                        documents.map((other) =>
                          other.key === document.key
                            ? { ...other, subject: event.target.value as SourceSubject | '' }
                            : other,
                        ),
                      )
                    }
                  >
                    <option value="">{t('eventDocuments.pickSubject')}</option>
                    <option value="this_event">{t('eventDocuments.thisEvent')}</option>
                    <option value="earlier_event">{t('eventDocuments.earlierEvent')}</option>
                  </NativeSelect>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('eventDocuments.remove', { name: document.file.name })}
                    onClick={() =>
                      onDocumentsChange(documents.filter(({ key }) => key !== document.key))
                    }
                  >
                    <X aria-hidden />
                  </Button>
                </div>
                {missing && (
                  <p role="alert" className="w-full text-sm font-semibold text-status-bad">
                    {t('eventDocuments.subjectRequired')}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {documents.length < MAX_DOCUMENTS && (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-mila-tint-strong p-4 text-center transition-colors',
            over && 'bg-card',
          )}
        >
          <UploadIcon className="size-5 text-mila-ink/70" aria-hidden />
          <Button
            type="button"
            variant="mila-soft"
            size="sm"
            onClick={() => input.current?.click()}
          >
            {t('eventDocuments.choose')}
          </Button>
          <p className="text-xs text-mila-ink/75">
            {t('eventDocuments.limits', { max: MAX_DOCUMENTS })}
          </p>
          <input
            ref={input}
            type="file"
            multiple
            accept={DOCUMENT_ACCEPT}
            aria-label={t('eventDocuments.choose')}
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
        </div>
      )}

      {documents.length > 0 && (
        <div className="flex flex-col gap-2">
          <FieldLabel htmlFor="documentsContext">{t('eventDocuments.context')}</FieldLabel>
          <Textarea
            id="documentsContext"
            rows={3}
            maxLength={MAX_CONTEXT}
            value={context}
            placeholder={t('eventDocuments.contextPlaceholder')}
            onChange={(event) => onContextChange(event.target.value)}
            className="bg-card"
          />
          <FieldDescription>{t('eventDocuments.contextHelp')}</FieldDescription>
        </div>
      )}
    </section>
  );
}
