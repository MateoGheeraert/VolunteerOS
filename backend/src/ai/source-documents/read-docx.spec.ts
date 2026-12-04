import { describe, expect, it } from 'vitest';
import { docxOf, paragraph, zipOf } from '../../../test/office-files.js';
import { readDocx } from './read-docx.js';

const texts = async (body: string) =>
  (await readDocx(docxOf(body))).records.map(({ text }) => text);

describe('readDocx', () => {
  it('numbers the paragraphs with text and the rows of each table, in order', async () => {
    const cell = (content: string) => `<w:tc>${content}</w:tc>`;
    const { records, complete } = await readDocx(
      docxOf(
        paragraph('Verslag') +
          paragraph('') +
          paragraph('Jan regelt de tent') +
          `<w:tbl><w:tr>${cell(paragraph('Uur'))}${cell(paragraph('Wie'))}</w:tr>` +
          `<w:tr>${cell(paragraph('18:00'))}${cell(paragraph('Piet') + paragraph('en An'))}</w:tr></w:tbl>` +
          paragraph('Tot dan'),
      ),
    );
    expect(records).toEqual([
      { location: { type: 'paragraph', paragraph: 1 }, text: 'Verslag' },
      { location: { type: 'paragraph', paragraph: 2 }, text: 'Jan regelt de tent' },
      { location: { type: 'table_row', table: 1, row: 1 }, text: 'Uur | Wie' },
      { location: { type: 'table_row', table: 1, row: 2 }, text: '18:00 | Piet en An' },
      { location: { type: 'paragraph', paragraph: 3 }, text: 'Tot dan' },
    ]);
    expect(complete).toBe(true);
  });

  it('joins the pieces of a paragraph, with tabs and line breaks as spaces', async () => {
    expect(
      await texts(
        '<w:p><w:r><w:t xml:space="preserve">Jan </w:t></w:r><w:r><w:t>regelt</w:t><w:tab/><w:t>dit &amp; dat</w:t><w:br/><w:t>snel</w:t></w:r></w:p>',
      ),
    ).toEqual(['Jan regelt dit & dat snel']);
  });

  it('reads tracked changes as accepted', async () => {
    expect(
      await texts(
        '<w:p><w:r><w:t>Blijft</w:t></w:r><w:del><w:r><w:delText>weg</w:delText></w:r></w:del><w:moveFrom><w:r><w:t>verplaatst</w:t></w:r></w:moveFrom><w:ins><w:r><w:t>, erbij</w:t></w:r></w:ins></w:p>',
      ),
    ).toEqual(['Blijft, erbij']);
  });

  it('reads a text box once', async () => {
    const box = `<wps:txbx><w:txbxContent>${paragraph('In het vak')}</w:txbxContent></wps:txbx>`;
    expect(
      await texts(
        `<w:p><w:r><w:t>Ernaast</w:t></w:r><w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r></w:p>`,
      ),
    ).toEqual(['In het vak', 'Ernaast']);
  });

  it('puts a table inside a cell in the row it stands in', async () => {
    const inner = `<w:tbl><w:tr><w:tc>${paragraph('x')}</w:tc><w:tc>${paragraph('y')}</w:tc></w:tr></w:tbl>`;
    expect(
      await texts(
        `<w:tbl><w:tr><w:tc>${paragraph('Bar')}${inner}</w:tc><w:tc>${paragraph('2')}</w:tc></w:tr></w:tbl>`,
      ),
    ).toEqual(['Bar x | y | 2']);
  });

  it.each([
    ['no_text', docxOf('<w:p><w:r><w:drawing/></w:r></w:p>')],
    ['corrupt', docxOf('<w:p><w:r>')],
    ['corrupt', zipOf({ 'hello.txt': 'hello' })],
    ['corrupt', new TextEncoder().encode('not a zip at all')],
    ['corrupt', docxOf(paragraph('Tekst')).slice(0, 300)],
    ['not_supported', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])],
    [
      'password',
      new Uint8Array([
        ...[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
        ...Buffer.from('EncryptedPackage', 'utf16le'),
      ]),
    ],
  ] as const)('says why it can not be read: %s', async (reason, bytes) => {
    await expect(readDocx(bytes)).rejects.toMatchObject({ name: 'UnreadableError', reason });
  });

  it('never expands entities the document defines itself', async () => {
    const document = zipOf({
      '_rels/.rels':
        '<Relationships><Relationship Id="a" Type="x/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml':
        '<!DOCTYPE d [<!ENTITY boom "boem">]><w:document><w:body><w:p><w:t>&boom;</w:t></w:p></w:body></w:document>',
    });
    await expect(readDocx(document)).rejects.toMatchObject({ reason: 'corrupt' });
  });

  it('stops at the limit', async () => {
    const { records, complete } = await readDocx(docxOf(paragraph('a'.repeat(1_000)).repeat(150)));
    expect(records).toHaveLength(100);
    expect(complete).toBe(false);
  });
});
