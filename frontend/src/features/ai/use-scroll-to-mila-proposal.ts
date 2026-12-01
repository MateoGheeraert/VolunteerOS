'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import {
  MILA_PROPOSAL_ATTRIBUTE,
  MILA_PROPOSALS_PARAM,
  MILA_PROPOSALS_VALUE,
} from '@/components/mila/mila-proposal';

/**
 * "Bekijk voorstellen" links to a page with `?mila=voorstellen` (MILA_PROPOSALS_QUERY): scroll to
 * its first proposal (every MilaProposal is marked). Returns whether the link asked for them, for
 * pages that show them elsewhere too (a dialog to open).
 */
export function useScrollToMilaProposal(): boolean {
  const show = useSearchParams().get(MILA_PROPOSALS_PARAM) === MILA_PROPOSALS_VALUE;
  useEffect(() => {
    if (!show) return;
    document
      .querySelector(`[${MILA_PROPOSAL_ATTRIBUTE}]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [show]);
  return show;
}
