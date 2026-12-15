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
  /** Entries of an event's history `get_activity` reads at once. */
  activityEntries: 50,
  /** How long a whole turn may take, all steps together. */
  turnTimeoutMs: 180_000,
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
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'answering' | 'done' | 'failed';
}

/**
 * What the model sees of the conversation: its last answered questions and answers, oldest first
 * (a question she couldn't answer is left out with its failure). It starts with a question, never
 * with an answer whose question fell outside the window. Earlier markers are removed, as their
 * refs belonged to the tools of that turn. An answer that started runs is followed by one line per
 * proposal block (`blocks`, by message id: proposalBlockLine), so she knows what became of them.
 */
export function historyForModel(
  messages: readonly StoredMessage[],
  blocks: ReadonlyMap<string, readonly string[]> = new Map(),
): { role: 'user' | 'assistant'; content: string }[] {
  const window = messages
    .filter((message, index) =>
      message.role === 'user'
        ? // A question counts while its answer is done or being written now.
          messages[index + 1]?.status !== 'failed'
        : message.status === 'done',
    )
    .slice(-CHAT_LIMITS.historyMessages);
  const firstQuestion = window.findIndex((message) => message.role === 'user');
  return window
    .slice(firstQuestion === -1 ? window.length : firstQuestion)
    .map(({ id, role, content }) => ({
      role,
      content: [stripMarkers(content), ...(blocks.get(id) ?? [])].join('\n\n'),
    }));
}

/** What one model did in a turn, as far as deciding how the turn ends. */
export interface AttemptOutcome {
  text: string;
  /** The SDK's finish reason of the last step; 'tool-calls' when the step limit stopped her. */
  finishReason: string | undefined;
}

/**
 * Why a turn that ran without errors still failed, or null when she answered. Stopped by the step
 * limit while still reading is `step_limit`, also when she already wrote something before: that
 * text is a start ("Ik kijk even…"), not an answer.
 */
export function turnFailure({
  text,
  finishReason,
}: AttemptOutcome): 'step_limit' | 'failed' | null {
  if (finishReason === 'tool-calls') return 'step_limit';
  if (text.trim() === '') return 'failed';
  return null;
}

/**
 * Whether the next provider may take over after a model failed. Not once she has said something
 * (another model would start over in front of the organizer), and not when the turn was stopped
 * or ran out of time: the next model would get the same stopped signal.
 */
export function mayFallBack({ text, stopped }: { text: string; stopped: boolean }): boolean {
  return text === '' && !stopped;
}

/** Time after which an answer still being written can only be left over from a crash. */
const STALE_AFTER_MS = CHAT_LIMITS.turnTimeoutMs + 60_000;

/** The moment before which an answer still `answering` is stale, and counts as failed. */
export const staleBefore = (now: Date): Date => new Date(now.getTime() - STALE_AFTER_MS);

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
