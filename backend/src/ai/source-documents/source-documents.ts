import type { UploadRow } from '../../db/schema/index.js';
import type { FileStorage } from '../../storage/file-storage.js';
import { readDocx } from './read-docx.js';
import { readCsv, readTxt } from './read-plain-text.js';
import { readXlsx } from './read-xlsx.js';
import { divideReading } from './reading-limit.js';
import { UnreadableError, type ReadRecords, type UnreadableReason } from './source-document.js';

type Reader = (bytes: Uint8Array) => ReadRecords | Promise<ReadRecords>;

/** The kinds of file Mila reads. Uploading checked that the extension matches the type. */
const READERS: Readonly<Record<string, Reader>> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': readDocx,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': readXlsx,
  'text/csv': readCsv,
  'text/plain': readTxt,
};
export const SOURCE_DOCUMENT_TYPES: readonly string[] = Object.keys(READERS);

export type SourceFile = Pick<
  UploadRow,
  'id' | 'name' | 'mimeType' | 'storageKey' | 'status' | 'deletedAt'
>;

export interface SourceDocument extends ReadRecords {
  uploadId: string;
  name: string;
}

export interface UnreadableDocument {
  uploadId: string;
  name: string;
  reason: UnreadableReason;
}

export interface SourceDocuments {
  documents: SourceDocument[];
  unreadable: UnreadableDocument[];
}

/**
 * Reads an event's source documents from storage as numbered records, within the limit over all
 * of them together (docs/info.md §7.12). A file that can't be read is reported and doesn't stop
 * the others. A storage failure does throw: the run can try again.
 *
 * The caller has checked that the files are the event's.
 */
export async function readSourceDocuments(
  storage: FileStorage,
  files: readonly SourceFile[],
): Promise<SourceDocuments> {
  const read: { file: SourceFile; content: ReadRecords }[] = [];
  const unreadable: UnreadableDocument[] = [];
  // One after another: a file is in memory as a whole while it is read.
  for (const file of files) {
    try {
      read.push({ file, content: await readFile(storage, file) });
    } catch (error) {
      if (!(error instanceof UnreadableError)) throw error;
      unreadable.push({ uploadId: file.id, name: file.name, reason: error.reason });
    }
  }
  const divided = divideReading(read.map(({ content }) => content));
  return {
    documents: read.map(({ file }, index) => ({
      uploadId: file.id,
      name: file.name,
      ...divided[index]!,
    })),
    unreadable,
  };
}

async function readFile(storage: FileStorage, file: SourceFile): Promise<ReadRecords> {
  const reader = READERS[file.mimeType];
  if (!reader) throw new UnreadableError('not_supported');
  // A deleted file stays in storage for a while, but it is no longer the event's.
  if (file.deletedAt || file.status !== 'ready') throw new UnreadableError('missing');
  const bytes = await storage.read(file.storageKey);
  if (!bytes) throw new UnreadableError('missing');
  return reader(bytes);
}
