import { describe, expect, it } from 'vitest';
import { addDocuments, documentError } from '@/features/document-review/schemas';

const file = (name: string, content = 'x') => new File([content], name, { lastModified: 1 });

describe('documentError', () => {
  it('takes only what Mila reads', () => {
    expect(documentError(file('draaiboek.DOCX'))).toBeNull();
    expect(documentError(file('kosten.xlsx'))).toBeNull();
    expect(documentError(file('kosten.csv'))).toBeNull();
    expect(documentError(file('verslag.txt'))).toBeNull();
    expect(documentError(file('verslag.pdf'))).toBe('eventDocuments.notReadable');
    expect(documentError(file('oud.doc'))).toBe('eventDocuments.notReadable');
    expect(documentError(file('leeg.txt', ''))).toBe('files.emptyFile');
  });
});

describe('addDocuments', () => {
  it('adds files without a choice yet, up to three', () => {
    const { documents, refused } = addDocuments(
      [],
      [file('a.txt'), file('b.txt'), file('c.txt'), file('d.txt')],
    );
    expect(documents.map((document) => [document.file.name, document.subject])).toEqual([
      ['a.txt', ''],
      ['b.txt', ''],
      ['c.txt', ''],
    ]);
    expect(refused).toEqual([{ name: 'd.txt', reason: 'eventDocuments.tooMany' }]);
  });

  it('does not add the same file twice', () => {
    const first = addDocuments([], [file('a.txt')]).documents;
    const { documents, refused } = addDocuments(first, [file('a.txt'), file('a.txt', 'other')]);
    expect(documents).toHaveLength(2);
    expect(refused).toEqual([{ name: 'a.txt', reason: 'eventDocuments.twice' }]);
  });
});
