import type { PendingUpload } from '@/api/generated/types.gen';
import { msg, type MessageKey } from '@/i18n/keys';
import { confirmUpload, startUpload } from '@/server/uploads/actions';
import type { FileOwner } from './files-panel';
import { mimeTypeOf, pickedFileError } from './schemas';

/** Why a file didn't make it, as a translation key. */
export class UploadFailed extends Error {
  constructor(readonly reason: MessageKey) {
    super(reason);
  }
}

/**
 * Uploads one file: Nest announces it and signs a URL, the browser PUTs the file straight to
 * storage (Nest never sees the bytes), then Nest confirms it. Returns the upload's id; throws
 * UploadFailed.
 */
export async function uploadFile({
  eventId,
  owner,
  file,
  onProgress,
}: {
  eventId: string;
  owner?: FileOwner;
  file: File;
  /** 0–1 while sending. */
  onProgress: (progress: number) => void;
}): Promise<string> {
  const mimeType = mimeTypeOf(file.name);
  const problem = pickedFileError(file);
  if (problem || !mimeType) throw new UploadFailed(problem ?? msg('files.typeNotAllowed'));

  const start = startUpload.bind(null, eventId);
  const started = await start({ name: file.name, mimeType, sizeBytes: file.size, ...owner });
  if (!started?.data) {
    throw new UploadFailed(started?.serverError?.message ?? msg('common.genericError'));
  }
  await put(file, started.data, onProgress).catch(() => {
    throw new UploadFailed(msg('files.uploadFailed'));
  });
  const confirmed = await confirmUpload.bind(null, eventId, started.data.id)();
  if (confirmed?.serverError || !confirmed?.data) {
    throw new UploadFailed(confirmed?.serverError?.message ?? msg('files.uploadFailed'));
  }
  return started.data.id;
}

/** The PUT to the signed URL, with progress. fetch() can't report upload progress; XHR can. */
function put(file: File, target: PendingUpload, onProgress: (progress: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', target.uploadUrl);
    // Signed into the URL: it must match exactly. The browser sets Content-Length itself.
    xhr.setRequestHeader('Content-Type', target.headers['Content-Type']);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload failed: ${xhr.status}`));
    xhr.onerror = () => reject(new Error('Upload failed: network error'));
    xhr.send(file);
  });
}
