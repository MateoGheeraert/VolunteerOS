import { stripMarkers } from './chat-refs.js';

/** The limits of Mila's chat (docs/info.md §7.13). */
export const CHAT_LIMITS = {
  /** Questions per organization per hour. */
  turnsPerHour: 60,
  /** Model steps (each a model call, with or without tools) in one turn. */
  stepsPerTurn: 8,
  /** Earlier messages the model sees; older ones stay stored and visible. */
  historyMessages: 20,
  /** Characters of one question. */
  questionLength: 2000,
} as const;

interface Edition {
  id: string;
  previousEditionId: string | null;
}

/**
 * The event and all its previous editions, newest first. Stops at an edition that isn't among
 * `editions` (deleted, or not the organization's), and at a link it already followed.
 */
export function editionChain<T extends Edition>(eventId: string, editions: readonly T[]): T[] {
  const byId = new Map(editions.map((edition) => [edition.id, edition]));
  const chain: T[] = [];
  const seen = new Set<string>();
  let next: string | null = eventId;
  while (next !== null && !seen.has(next)) {
    const edition = byId.get(next);
    if (!edition) break;
    chain.push(edition);
    seen.add(next);
    next = edition.previousEditionId;
  }
  return chain;
}

interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  status: 'answering' | 'done' | 'failed';
}

/**
 * What the model sees of the conversation: its last answered questions and answers, oldest first
 * (a question she couldn't answer is left out with its failure). Earlier
 * markers are removed, as their refs belonged to the tools of that turn.
 */
export function historyForModel(
  messages: readonly StoredMessage[],
): { role: 'user' | 'assistant'; content: string }[] {
  return messages
    .filter((message, index) =>
      message.role === 'user'
        ? // A question counts while its answer is done or being written now.
          messages[index + 1]?.status !== 'failed'
        : message.status === 'done',
    )
    .slice(-CHAT_LIMITS.historyMessages)
    .map(({ role, content }) => ({ role, content: stripMarkers(content) }));
}

/** Whether the organization may ask another question this hour. */
export function turnAllowed(turnsLastHour: number): boolean {
  return turnsLastHour < CHAT_LIMITS.turnsPerHour;
}

const TITLE_LENGTH = 60;

/** A conversation's title: its first question, on one line, cut at a word. */
export function conversationTitle(question: string): string {
  const line = question.replace(/\s+/g, ' ').trim();
  if (line.length <= TITLE_LENGTH) return line;
  const cut = line.slice(0, TITLE_LENGTH - 1);
  const atWord = cut.slice(0, cut.lastIndexOf(' '));
  return `${atWord || cut}…`;
}
