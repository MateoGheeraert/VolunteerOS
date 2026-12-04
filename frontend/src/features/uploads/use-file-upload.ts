'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import type { FileOwner } from './files-panel';
import { uploadFile, UploadFailed } from './upload-file';

/** A file on its way up, for the progress list. */
export interface UploadInProgress {
  key: string;
  name: string;
  /** 0–1 while sending. */
  progress: number;
}

/**
 * Uploads picked or dropped files (see `uploadFile`). Files go one after another; a failure skips
 * that file with a toast and carries on with the rest.
 */
export function useFileUpload({
  eventId,
  owner,
  onUploaded,
}: {
  eventId: string;
  owner?: FileOwner;
  onUploaded: () => void;
}) {
  const t = useTranslations();
  const [inProgress, setInProgress] = useState<UploadInProgress[]>([]);

  const upload = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const queued = files.map((file, index) => ({
        file,
        key: `${Date.now()}-${index}-${file.name}`,
      }));
      setInProgress((list) => [
        ...list,
        ...queued.map(({ file, key }) => ({ key, name: file.name, progress: 0 })),
      ]);
      let uploaded = 0;
      for (const { file, key } of queued) {
        try {
          await uploadFile({
            eventId,
            owner,
            file,
            onProgress: (progress) =>
              setInProgress((list) => list.map((u) => (u.key === key ? { ...u, progress } : u))),
          });
          uploaded++;
        } catch (error) {
          const reason = t(error instanceof UploadFailed ? error.reason : 'common.genericError');
          toast.error(t('files.couldNotUpload', { name: file.name, reason }));
        } finally {
          setInProgress((list) => list.filter((u) => u.key !== key));
        }
      }
      if (uploaded > 0) onUploaded();
    },
    [eventId, owner, onUploaded, t],
  );

  return { upload, inProgress };
}
