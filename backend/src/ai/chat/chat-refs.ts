import type { ChatSource, ChatSourceType } from './chat.types.js';

/** The letter of each kind of record in a ref (`T3`): what Mila sees instead of an id. */
const LETTERS: Record<ChatSourceType, string> = {
  event: 'E',
  task: 'T',
  team: 'G',
  shift: 'S',
  budget_entry: 'B',
  supplier: 'L',
  upload: 'F',
  activity: 'A',
  label: 'K',
};

/**
 * The records the tools of one turn handed to Mila, each under a ref. The same record keeps its
 * ref when a second tool returns it, so her markers stay unambiguous within the turn.
 */
export class RefRegistry {
  private readonly byRef = new Map<string, ChatSource>();
  private readonly byRecord = new Map<string, string>();
  private readonly counts = new Map<string, number>();

  add(record: Omit<ChatSource, 'ref'>): string {
    const key = `${record.type}:${record.id}`;
    const known = this.byRecord.get(key);
    if (known) return known;
    const letter = LETTERS[record.type];
    const count = (this.counts.get(letter) ?? 0) + 1;
    this.counts.set(letter, count);
    const ref = `${letter}${count}`;
    this.byRef.set(ref, { ref, ...record });
    this.byRecord.set(key, ref);
    return ref;
  }

  get(ref: string): ChatSource | undefined {
    return this.byRef.get(ref);
  }
}

/** A marker with one or more refs, and the space before it: ` [T1]`, ` [T1, B2]`. */
const MARKER = / ?\[([A-Z]\d+(?:\s*,\s*[A-Z]\d+)*)\]/g;

/**
 * Turns Mila's markers into the records they point to. A ref no tool returned this turn is
 * dropped from the text: she may not cite what she didn't read (§14 Rule 4).
 */
export function resolveMarkers(
  text: string,
  refs: RefRegistry,
): { text: string; sources: ChatSource[] } {
  const sources = new Map<string, ChatSource>();
  const resolved = text.replace(MARKER, (marker, inner: string) => {
    const known = inner
      .split(',')
      .map((ref) => ref.trim())
      .filter((ref) => refs.get(ref) !== undefined);
    if (known.length === 0) return '';
    for (const ref of known) {
      if (!sources.has(ref)) sources.set(ref, refs.get(ref) as ChatSource);
    }
    const space = marker.startsWith(' ') ? ' ' : '';
    return `${space}[${known.join(', ')}]`;
  });
  return { text: resolved, sources: [...sources.values()] };
}

/** An earlier answer without its markers: its refs belonged to the tools of that turn. */
export function stripMarkers(text: string): string {
  return text.replace(MARKER, '');
}
