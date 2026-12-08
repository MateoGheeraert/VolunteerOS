import type { MilaChatSource } from '@/api/generated/types.gen';

/** Where a source chip leads: the item's page, opened on it where the page can. */
export function sourceHref(source: MilaChatSource): string {
  const event = `/events/${source.eventId}`;
  switch (source.type) {
    case 'task':
      return `${event}/tasks`;
    case 'team':
    case 'shift':
      return `${event}/planning`;
    case 'budget_entry':
      return `${event}/budget?entry=${source.id}`;
    case 'supplier':
      return `/suppliers/${source.id}`;
    case 'upload':
      return `${event}/files`;
    case 'event':
    case 'activity':
      return event;
  }
}

export type AnswerPart =
  { kind: 'text'; text: string } | { kind: 'source'; source: MilaChatSource };

/** `[T3]` or `[B1, B4]`, with the space before it. The same shape as the backend's. */
const MARKER = / ?\[([A-Z]\d+(?:\s*,\s*[A-Z]\d+)*)\]/g;

/** Her saved answer as text with a chip for each source she cited; unknown refs are left out. */
export function answerParts(content: string, sources: readonly MilaChatSource[]): AnswerPart[] {
  const byRef = new Map(sources.map((source) => [source.ref, source]));
  const parts: AnswerPart[] = [];
  let from = 0;
  for (const match of content.matchAll(MARKER)) {
    if (match.index > from) parts.push({ kind: 'text', text: content.slice(from, match.index) });
    for (const ref of (match[1] ?? '').split(',')) {
      const source = byRef.get(ref.trim());
      if (source) parts.push({ kind: 'source', source });
    }
    from = match.index + match[0].length;
  }
  if (from < content.length) parts.push({ kind: 'text', text: content.slice(from) });
  return parts;
}

/** Her answer as it streams in: without markers, also one cut off at the end. */
export const streamingText = (text: string): string =>
  text.replace(MARKER, '').replace(/ ?\[[A-Z][\d,\sA-Z]*$/, '');

/** Splits what the stream has delivered so far into complete lines and the rest. */
export function readLines(buffer: string): { lines: string[]; rest: string } {
  const pieces = buffer.split('\n');
  const rest = pieces.pop() ?? '';
  return { lines: pieces.filter((line) => line.trim() !== ''), rest };
}
