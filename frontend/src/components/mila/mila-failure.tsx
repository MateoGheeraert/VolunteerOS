import { useTranslations } from 'next-intl';
import type { AiRun } from '@/api/generated/types.gen';

export type MilaFailureReason = NonNullable<AiRun['failureReason']>;

/** Why her last request failed, in her words: the same on every surface. */
export function MilaFailure({ reason }: { reason: MilaFailureReason | null }) {
  const t = useTranslations('mila.common.failure');
  return <>{t(reason ?? 'failed')}</>;
}
