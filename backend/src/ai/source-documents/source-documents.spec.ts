import { describe, expect, it } from 'vitest';
import { FakeFileStorage } from '../../../test/fake-file-storage.js';
import { docxOf, paragraph } from '../../../test/office-files.js';
import { divideReading } from './reading-limit.js';
import {
  joinCells,
  locationLabel,
  MAX_RECORD_CHARACTERS,
  splitText,
  type ReadRecords,
} from './source-document.js';
import { readSourceDocuments, type SourceFile } from './source-documents.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const utf8 = (text: string) => new TextEncoder().encode(text);

function file(name: string, mimeType: string, more: Partial<SourceFile> = {}): SourceFile {
  return {
    id: `id-${name}`,
    name,
    mimeType,
    storageKey: `key-${name}`,
    status: 'ready',
    deletedAt: null,
    ...more,
  };
}

describe('readSourceDocuments', () => {
  it('reads each file, and one that can not be read does not stop the others', async () => {
    const storage = new FakeFileStorage();
    storage.contents.set('key-verslag.docx', docxOf(paragraph('Jan regelt de tent')));
    storage.contents.set('key-kapot.docx', utf8('kapot'));
    storage.contents.set('key-weg.txt', utf8('nog in opslag'));
    storage.contents.set('key-kosten.csv', utf8('Tent;350'));

    const result = await readSourceDocuments(storage, [
      file('verslag.docx', DOCX),
      file('kapot.docx', DOCX),
      file('weg.txt', 'text/plain', { deletedAt: new Date() }),
      file('nooit.txt', 'text/plain'),
      file('halverwege.txt', 'text/plain', { status: 'pending' }),
      file('foto.png', 'image/png'),
      file('kosten.csv', 'text/csv'),
    ]);

    expect(result.documents).toEqual([
      {
        uploadId: 'id-verslag.docx',
        name: 'verslag.docx',
        records: [{ location: { type: 'paragraph', paragraph: 1 }, text: 'Jan regelt de tent' }],
        complete: true,
      },
      {
        uploadId: 'id-kosten.csv',
        name: 'kosten.csv',
        records: [{ location: { type: 'row', row: 1 }, text: 'Tent | 350' }],
        complete: true,
      },
    ]);
    expect(result.unreadable.map(({ name, reason }) => [name, reason])).toEqual([
      ['kapot.docx', 'corrupt'],
      ['weg.txt', 'missing'],
      ['nooit.txt', 'missing'],
      ['halverwege.txt', 'missing'],
      ['foto.png', 'not_supported'],
    ]);
  });

  it('lets a storage failure through, so a run can try again', async () => {
    const storage = new FakeFileStorage();
    storage.read = () => Promise.reject(new Error('R2 is down'));
    await expect(readSourceDocuments(storage, [file('a.txt', 'text/plain')])).rejects.toThrow(
      'R2 is down',
    );
  });

  it('reads at most 100,000 characters over all files', async () => {
    const storage = new FakeFileStorage();
    const lines = (count: number) => utf8(`${'x'.repeat(999)}y\n`.repeat(count));
    storage.contents.set('key-lang.txt', lines(500));
    storage.contents.set('key-kort.txt', lines(10));
    storage.contents.set('key-ook-lang.txt', lines(200));
    const { documents } = await readSourceDocuments(storage, [
      file('lang.txt', 'text/plain'),
      file('kort.txt', 'text/plain'),
      file('ook-lang.txt', 'text/plain'),
    ]);
    expect(
      documents.map(({ name, records, complete }) => [name, records.length, complete]),
    ).toEqual([
      ['lang.txt', 45, false],
      ['kort.txt', 10, true],
      ['ook-lang.txt', 45, false],
    ]);
    expect(documents[0]?.records.at(-1)?.location).toEqual({ type: 'line', line: 45 });
  });
});

describe('divideReading', () => {
  const of = (count: number, complete = true): ReadRecords => ({
    complete,
    records: Array.from({ length: count }, (_, i) => ({
      location: { type: 'row', row: i + 1 },
      text: '1234567890',
    })),
  });
  const counts = (files: ReadRecords[], limit: number) =>
    divideReading(files, limit).map(({ records, complete }) => [records.length, complete]);

  it('gives what a short file leaves over to the longer ones', () => {
    expect(counts([of(100), of(2), of(6)], 120)).toEqual([
      [5, false],
      [2, true],
      [5, false],
    ]);
  });

  it('keeps everything that fits, and a file that was cut while reading stays cut', () => {
    expect(counts([of(5), of(5, false)], 100)).toEqual([
      [5, true],
      [5, false],
    ]);
    expect(counts([], 100)).toEqual([]);
  });
});

describe('records', () => {
  it('splits a long text at spaces', () => {
    expect(splitText('een twee drie', 8)).toEqual(['een twee', 'drie']);
    expect(splitText('abcdefgh', 3)).toEqual(['abc', 'def', 'gh']);
    expect(splitText('', 3)).toEqual([]);
    expect(
      splitText('a '.repeat(3_000).trim()).every((t) => t.length <= MAX_RECORD_CHARACTERS),
    ).toBe(true);
  });

  it('makes one line of a row', () => {
    expect(joinCells(['Tent\nhuren', undefined, ' 350 ', '', undefined])).toBe(
      'Tent huren |  | 350',
    );
    expect(joinCells(['', undefined])).toBe('');
  });

  it('says where a record stands', () => {
    expect(locationLabel({ type: 'paragraph', paragraph: 3 })).toBe('alinea 3');
    expect(locationLabel({ type: 'table_row', table: 1, row: 2 })).toBe('tabel 1, rij 2');
    expect(locationLabel({ type: 'sheet_row', sheet: 'Kosten', row: 14 })).toBe(
      'rij 14 op blad Kosten',
    );
    expect(locationLabel({ type: 'row', row: 4 })).toBe('rij 4');
    expect(locationLabel({ type: 'line', line: 9 })).toBe('regel 9');
  });
});
