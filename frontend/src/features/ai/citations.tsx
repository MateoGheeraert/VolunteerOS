'use client';

import { useTranslations } from 'next-intl';
import type { AiCitation } from '@/api/generated/types.gen';

/** "Gebaseerd op: Tent huren (taak), Kerstmarkt 2025": every proposal says where it comes from. */
export function Citations({ citations }: { citations: AiCitation[] }) {
  const t = useTranslations('mila.common');
  if (citations.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      <span className="font-bold text-mila-ink/80">{t('basedOn')} </span>
      {citations
        .map((citation) => `${citation.label} (${t(`citationType.${citation.type}`)})`)
        .join(', ')}
    </p>
  );
}
