import { describe, expect, it } from 'vitest';
import { readCsv, readTxt } from './read-plain-text.js';
import { UnreadableError } from './source-document.js';

const utf8 = (text: string) => new TextEncoder().encode(text);
const rows = (text: string) => readCsv(utf8(text)).records.map(({ text: row }) => row);
const reasonOf = (read: () => unknown) => {
  try {
    read();
  } catch (error) {
    if (error instanceof UnreadableError) return error.reason;
    throw error;
  }
  return null;
};

describe('readTxt', () => {
  it('gives each line with text its own number', () => {
    expect(readTxt(utf8('Verslag\r\n\r\n  Jan regelt\tde tent \nKlaar')).records).toEqual([
      { location: { type: 'line', line: 1 }, text: 'Verslag' },
      { location: { type: 'line', line: 3 }, text: 'Jan regelt de tent' },
      { location: { type: 'line', line: 4 }, text: 'Klaar' },
    ]);
  });

  it('reads the encodings Windows writes', () => {
    const text = (bytes: number[]) => readTxt(new Uint8Array(bytes)).records[0]?.text;
    expect(text([0x63, 0x61, 0x66, 0xe9])).toBe('café');
    expect(text([0x80, 0x20, 0x35])).toBe('€ 5');
    expect(text([0xef, 0xbb, 0xbf, 0x63, 0xc3, 0xa9])).toBe('cé');
    expect(text([0xff, 0xfe, 0x63, 0x00, 0xe9, 0x00])).toBe('cé');
  });

  it('refuses an empty file and a binary one', () => {
    expect(reasonOf(() => readTxt(utf8(' \n \n')))).toBe('no_text');
    expect(reasonOf(() => readTxt(new Uint8Array([0x50, 0x4b, 0x00, 0x04])))).toBe('corrupt');
  });
});

describe('readCsv', () => {
  it('reads a Belgian file: semicolons, decimal commas and quotes', () => {
    expect(readCsv(utf8('Post;Bedrag\r\n\r\n"Tent; café";1234,5\r\n')).records).toEqual([
      { location: { type: 'row', row: 1 }, text: 'Post | Bedrag' },
      { location: { type: 'row', row: 3 }, text: 'Tent; café | 1234,5' },
    ]);
  });

  it('finds the separator, also when the others stand in the texts', () => {
    expect(rows('a,b\n"x; y",2\n')).toEqual(['a | b', 'x; y | 2']);
    expect(rows('a;b\nx, y;2,5\nz, w;3,5')).toEqual(['a | b', 'x, y | 2,5', 'z, w | 3,5']);
    expect(rows('a\tb\n1,5\t2')).toEqual(['a | b', '1,5 | 2']);
    expect(rows('sep=|\r\na|b;c')).toEqual(['a | b;c']);
    expect(rows('Tent\nDrank')).toEqual(['Tent', 'Drank']);
  });

  it('keeps empty cells in their place', () => {
    expect(rows('a;;c;;\n;b;;;')).toEqual(['a | | c', '| b']);
  });
});
