import type { UIMessage } from 'ai';
import type { MilaChatData, MilaChatSource, MilaMessage } from '@/api/generated/types.gen';

/** Where a source chip leads: the item's page, opened on it where the page can. */
export function sourceHref(source: MilaChatSource): string {
  const event = `/events/${source.eventId}`;
  switch (source.type) {
    case 'task':
      return `${event}/tasks?task=${source.id}`;
    case 'team':
      return `${event}/planning?team=${source.id}`;
    case 'shift':
      return `${event}/planning?shift=${source.id}`;
    case 'budget_entry':
      return `${event}/budget?entry=${source.id}`;
    case 'supplier':
      return `/suppliers/${source.id}`;
    // Files are a list without a view per file, and the activity has no page of its own.
    case 'upload':
      return `${event}/files`;
    case 'event':
    case 'activity':
      return event;
  }
}

/** `[T3]` or `[B1, B4]`, with the space before it. The same shape as the backend's. */
const MARKER = / ?\[([A-Z]\d+(?:\s*,\s*[A-Z]\d+)*)\]/g;

const escapeLabel = (label: string) => label.replace(/[[\]\\]/g, (char) => `\\${char}`);

/**
 * Her saved answer as markdown, each marker a link to the item it cites (the chat shows those as
 * chips). Refs she has no source for are left out.
 */
export function answerMarkdown(content: string, sources: readonly MilaChatSource[]): string {
  const byRef = new Map(sources.map((source) => [source.ref, source]));
  return content.replace(MARKER, (_marker, refs: string) =>
    refs
      .split(',')
      .map((ref) => byRef.get(ref.trim()))
      .filter((source) => source !== undefined)
      .map((source) => ` [${escapeLabel(source.label)}](${sourceHref(source)})`)
      .join(''),
  );
}

/** A link to one of her sources: inside the app, never to another site. */
export const isSourceLink = (href: string | undefined): boolean =>
  href !== undefined && href.startsWith('/') && !href.startsWith('//');

/** Her answer as it streams in: without markers, also one cut off at the end. */
export const streamingText = (text: string): string =>
  text.replace(MARKER, '').replace(/ ?\[[A-Z][\d,\sA-Z]*$/, '');

/** The id of her saved answer's part in a chat message (the backend's ANSWER_PART). */
export const ANSWER_PART = 'answer';

/** Mila's chat messages: questions as text, her answers with the data parts of the stream. */
export type MilaUIMessage = UIMessage<never, MilaChatData>;

/** A stored conversation as chat messages, the shape her stream builds them in. */
export function toChatMessages(messages: readonly MilaMessage[]): MilaUIMessage[] {
  return messages.map((message) =>
    message.role === 'user'
      ? { id: message.id, role: 'user', parts: [{ type: 'text', text: message.content }] }
      : {
          id: message.id,
          role: 'assistant',
          parts: [{ type: 'data-answer', id: ANSWER_PART, data: message }],
        },
  );
}
