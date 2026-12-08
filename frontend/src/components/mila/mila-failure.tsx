import { useTranslations } from 'next-intl';
import type { AiRun, MilaMessage } from '@/api/generated/types.gen';

/** Why a run or a chat answer failed. */
export type MilaFailureReason = NonNullable<AiRun['failureReason'] | MilaMessage['failureReason']>;

/** Why her last request failed, in her words: the same on every surface. */
export function MilaFailure({ reason }: { reason: MilaFailureReason | null }) {
  const t = useTranslations('mila.common.failure');
  return <>{t(reason ?? 'failed')}</>;
}
