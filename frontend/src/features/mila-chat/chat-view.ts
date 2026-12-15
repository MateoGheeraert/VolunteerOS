import type { UIMessage } from 'ai';
import type {
  AiItemChangePayload,
  AiRun,
  AiSuggestion,
  MilaChatData,
  MilaChatSource,
  MilaMessage,
  MilaProposalBlock,
} from '@/api/generated/types.gen';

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
    // Labels have no page of their own: they show on the tasks.
    case 'label':
      return `${event}/tasks`;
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

/** The features she can start from the chat, whose runs show as a proposal block. */
const BLOCK_FEATURES = [
  'task_suggestions',
  'shift_suggestions',
  'budget_review',
  'promotion_plan',
] as const;
export type BlockFeature = (typeof BLOCK_FEATURES)[number];

/** A run's feature, when the chat shows its block; null for any other. */
export const blockFeature = (feature: AiRun['feature']): BlockFeature | null =>
  (BLOCK_FEATURES as readonly string[]).includes(feature) ? (feature as BlockFeature) : null;

/** The page each feature's proposals stand on, below the event. */
export const blockPage: Record<BlockFeature, string> = {
  task_suggestions: 'tasks',
  shift_suggestions: 'planning',
  budget_review: 'budget',
  promotion_plan: 'promotion',
};

/** What became of a decided proposal, for its badge; null while it is open. */
export function decidedLabel(
  status: AiSuggestion['status'],
): 'accepted' | 'rejected' | 'replaced' | null {
  switch (status) {
    case 'pending':
      return null;
    case 'accepted':
      return 'accepted';
    case 'rejected':
      return 'rejected';
    case 'dismissed_stale':
      return 'replaced';
  }
}

/**
 * Her answers' proposal blocks as the page last loaded them, by message. They change after the
 * answer (a run finishes, a proposal is decided), so the chat shows these rather than the copy
 * that came with her answer's stream.
 */
export const blocksByMessage = (
  messages: readonly MilaMessage[],
): ReadonlyMap<string, MilaProposalBlock[]> =>
  new Map(messages.map((message) => [message.id, message.proposals]));

/** The reasons a run gives for leaving something out that the chat has words for. */
const DROP_REASONS = [
  'exists',
  'duplicate',
  'unbacked',
  'too_many',
  'amount_unbacked',
  'field_filled',
  'invalid_value',
  'invalid',
  'no_change',
  'empty',
  'decided',
  'over_budget',
  'outside_hours',
  'too_many_shifts',
] as const;
export type DropReason = (typeof DROP_REASONS)[number] | 'other';

/** A run's reason as one the chat can say; `other` for one it doesn't know. */
export const dropReason = (reason: string): DropReason =>
  (DROP_REASONS as readonly string[]).includes(reason) ? (reason as DropReason) : 'other';

/** What became of one of her changes, for its badge; null while it is open. */
export function changeStatus(
  status: AiSuggestion['status'],
): 'accepted' | 'rejected' | 'outdated' | null {
  switch (status) {
    case 'pending':
      return null;
    case 'accepted':
      return 'accepted';
    case 'rejected':
      return 'rejected';
    // A change is closed when its item moved on in the meantime (docs/info.md §7.13).
    case 'dismissed_stale':
      return 'outdated';
  }
}

/** Where the item of a change stands; null for one that has no page to open. */
export function changeHref(eventId: string, change: AiItemChangePayload): string | null {
  const event = `/events/${eventId}`;
  const id = change.itemId;
  switch (change.itemType) {
    case 'event':
      return event;
    case 'task':
      return id ? `${event}/tasks?task=${id}` : `${event}/tasks`;
    case 'budget_entry':
      return id ? `${event}/budget?entry=${id}` : `${event}/budget`;
    case 'team':
      return id ? `${event}/planning?team=${id}` : `${event}/planning`;
    case 'shift':
      return id ? `${event}/planning?shift=${id}` : `${event}/planning`;
    case 'supplier':
      return id ? `/suppliers/${id}` : '/suppliers';
    case 'label':
      return `${event}/tasks`;
    case 'upload':
      return `${event}/files`;
  }
}

/** A field whose text is too long to show as old → new on one line. */
export const isLongText = (field: AiItemChangePayload['changes'][number]): boolean =>
  field.fromText.length + field.toText.length > 80 ||
  field.fromText.includes('\n') ||
  field.toText.includes('\n');
