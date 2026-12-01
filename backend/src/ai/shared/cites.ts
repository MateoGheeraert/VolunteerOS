import type { Citation } from '../ai.types.js';

/**
 * The references Mila cites. The prompt numbers its records as `[P1]`; models sometimes copy the
 * brackets, which changes nothing about what they cite. Pure.
 */

/** One reference without its brackets: "[P1]" → "P1". */
export const cleanRef = (ref: string): string => ref.replace(/[[\]]/g, '').trim();

/** The references a model cited, each once. */
export const cleanRefs = (cites: string[]): string[] => [...new Set(cites.map(cleanRef))];

/** The cited records, or null when nothing is cited or any reference is unknown. */
export function resolveCites(
  cites: string[],
  refs: ReadonlyMap<string, Citation>,
): Citation[] | null {
  const unique = cleanRefs(cites);
  if (unique.length === 0) return null;
  const citations = unique.map((ref) => refs.get(ref));
  return citations.every((citation) => citation !== undefined) ? citations : null;
}
