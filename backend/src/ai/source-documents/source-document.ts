/**
 * What a source document becomes before Mila reads it (docs/info.md §7.12): numbered records, so
 * every proposal can cite the row or paragraph it comes from. Pure.
 */

/** Where in its file a record stands, as the organizer can find it again. All counts start at 1. */
export type SourceLocation =
  | { type: 'paragraph'; paragraph: number }
  | { type: 'table_row'; table: number; row: number }
  | { type: 'sheet_row'; sheet: string; row: number }
  | { type: 'row'; row: number }
  | { type: 'line'; line: number };

export interface SourceRecord {
  location: SourceLocation;
  text: string;
}

/** What was read of one file, in order. */
export interface ReadRecords {
  records: SourceRecord[];
  /** False when reading stopped at the limit: the last record is how far it got. */
  complete: boolean;
}

/**
 * Why a file can't be read:
 * - `missing`: it was deleted meanwhile.
 * - `password`: it is protected.
 * - `corrupt`: it is damaged, or not what its extension says.
 * - `no_text`: nothing but images, or empty.
 * - `too_large`: it unpacks to more than may be read.
 * - `not_supported`: another kind of file, such as an old .doc named .docx.
 */
export const UNREADABLE_REASONS = [
  'missing',
  'password',
  'corrupt',
  'no_text',
  'too_large',
  'not_supported',
] as const;
export type UnreadableReason = (typeof UNREADABLE_REASONS)[number];

/** The file can't be read: an outcome to tell the organizer, not a bug. */
export class UnreadableError extends Error {
  constructor(
    readonly reason: UnreadableReason,
    options?: ErrorOptions,
  ) {
    super(`The document can't be read: ${reason}`, options);
    this.name = 'UnreadableError';
  }
}

/** What Mila reads over all files of one event together. */
export const MAX_SOURCE_CHARACTERS = 100_000;
/** Longer records are split, so a citation stays a quote and a long paragraph can be cut. */
export const MAX_RECORD_CHARACTERS = 2_000;

/** "rij 14 op blad Kosten": where a record stands, for the organizer. */
export function locationLabel(location: SourceLocation): string {
  switch (location.type) {
    case 'paragraph':
      return `alinea ${location.paragraph}`;
    case 'table_row':
      return `tabel ${location.table}, rij ${location.row}`;
    case 'sheet_row':
      return `rij ${location.row} op blad ${location.sheet}`;
    case 'row':
      return `rij ${location.row}`;
    case 'line':
      return `regel ${location.line}`;
  }
}

/** One line of text, without control characters, invisible ones or repeated spaces. */
export const cleanText = (text: string): string => text.replace(/[\s\p{Cc}​﻿]+/gu, ' ').trim();

const CELL_SEPARATOR = ' | ';
/** More empty cells than this between two cells is a stray cell, not a layout. */
const MAX_EMPTY_CELLS = 20;

/** A table row as one line. Empty cells keep their place, so columns line up between rows. */
export function joinCells(cells: readonly (string | undefined)[]): string {
  const kept: string[] = [];
  let last = -1;
  // `forEach` skips the holes of a sparse array: a stray cell in Excel's last column costs nothing.
  cells.forEach((cell, index) => {
    const text = cleanText(cell ?? '');
    if (!text) return;
    const empty = index - last - 1;
    for (let i = 0; i < (empty > MAX_EMPTY_CELLS ? 1 : empty); i++) kept.push('');
    kept.push(text);
    last = index;
  });
  return kept.join(CELL_SEPARATOR);
}

/** Cuts a long text at spaces into pieces of at most `max` characters. */
export function splitText(text: string, max = MAX_RECORD_CHARACTERS): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max);
    const end = space > 0 ? space : max;
    pieces.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/** Collects a file's records up to the limit. Readers stop as soon as it is `full`. */
export class RecordCollector {
  private readonly records: SourceRecord[] = [];
  private characters = 0;
  private cut = false;

  constructor(private readonly limit = MAX_SOURCE_CHARACTERS) {}

  /** There was more than the limit allows. */
  get full(): boolean {
    return this.cut;
  }

  /** Empty text is not a record. */
  add(location: SourceLocation, text: string): void {
    for (const piece of splitText(cleanText(text))) {
      if (this.cut || this.characters + piece.length > this.limit) {
        this.cut = true;
        return;
      }
      this.records.push({ location, text: piece });
      this.characters += piece.length;
    }
  }

  result(): ReadRecords {
    if (this.records.length === 0) throw new UnreadableError('no_text');
    return { records: this.records, complete: !this.cut };
  }
}
