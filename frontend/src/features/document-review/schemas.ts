import type { StartDocumentReview } from '@/api/generated/types.gen';
import { zStartDocumentReview } from '@/api/generated/zod.gen';
import { pickedFileError, extensionOf } from '@/features/uploads/schemas';
import { msg, type MessageKey } from '@/i18n/keys';

/** Setting up an event from documents (docs/info.md §7.12). */

export type SourceSubject = StartDocumentReview['sources'][number]['subject'];

/** The same limit as the backend (document-review.api-schemas.ts). */
export const MAX_DOCUMENTS = 3;
export const MAX_CONTEXT = zStartDocumentReview.shape.context.unwrap().unwrap().maxLength ?? 2000;

/** What Mila reads. The backend has the same list and decides (source-documents.ts). */
const READABLE = ['docx', 'xlsx', 'csv', 'txt'];
export const DOCUMENT_ACCEPT = READABLE.map((extension) => `.${extension}`).join(',');

/** A document picked in the new-event form, before there is an event to upload it to. */
export interface PickedDocument {
  key: string;
  file: File;
  /** Empty until the organizer says which event it describes. */
  subject: SourceSubject | '';
}

/** Why a picked file isn't one Mila can read, or null. */
export function documentError(file: { name: string; size: number }): MessageKey | null {
  if (!READABLE.includes(extensionOf(file.name))) return msg('eventDocuments.notReadable');
  return pickedFileError(file);
}

/** Adds picked files up to the limit. Says what didn't make it. */
export function addDocuments(
  current: PickedDocument[],
  files: File[],
): { documents: PickedDocument[]; refused: { name: string; reason: MessageKey }[] } {
  const documents = [...current];
  const refused: { name: string; reason: MessageKey }[] = [];
  for (const file of files) {
    const problem =
      documentError(file) ??
      (documents.length >= MAX_DOCUMENTS ? msg('eventDocuments.tooMany') : null) ??
      (documents.some(({ file: { name, size } }) => name === file.name && size === file.size)
        ? msg('eventDocuments.twice')
        : null);
    if (problem) refused.push({ name: file.name, reason: problem });
    else
      documents.push({ key: `${file.name}-${file.size}-${file.lastModified}`, file, subject: '' });
  }
  return { documents, refused };
}
