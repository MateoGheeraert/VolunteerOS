import { describe, expect, it } from 'vitest';
import { xlsxOf } from '../../../test/office-files.js';
import { readXlsx } from './read-xlsx.js';
import { formatNumber, meaningOf } from './xlsx-values.js';
import { ZipArchive } from './zip-archive.js';

describe('readXlsx', () => {
  it('reads the rows of every sheet, with the row numbers Excel shows', async () => {
    const { records } = await readXlsx(
      xlsxOf({
        sharedStrings:
          '<si><t>Post</t></si><si><r><t>Tent </t></r><r><t>huren</t></r><rPh><t>x</t></rPh></si>',
        sheets: {
          Kosten:
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Bedrag</t></is></c></row>' +
            '<row r="2"/>' +
            '<row r="14"><c r="A14" t="s"><v>1</v></c><c r="C14"><v>782.30000000000007</v></c></row>',
          Bar: '<row><c t="str"><f>A1</f><v>Bier</v></c><c t="b"><v>1</v></c><c t="e"><v>#REF!</v></c></row>',
        },
      }),
    );
    expect(records).toEqual([
      { location: { type: 'sheet_row', sheet: 'Kosten', row: 1 }, text: 'Post | | Bedrag' },
      { location: { type: 'sheet_row', sheet: 'Kosten', row: 14 }, text: 'Tent huren | | 782.3' },
      { location: { type: 'sheet_row', sheet: 'Bar', row: 1 }, text: 'Bier | ja' },
    ]);
  });

  it('reads dates, times and percentages as what they are', async () => {
    const { records } = await readXlsx(
      xlsxOf({
        styles:
          '<numFmts><numFmt numFmtId="164" formatCode="d\\ mmm\\ yyyy\\ h:mm"/></numFmts>' +
          '<cellStyleXfs><xf numFmtId="9"/></cellStyleXfs>' +
          '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="9"/></cellXfs>',
        sheets: {
          Blad1:
            '<row r="1"><c s="0"><v>46375</v></c><c s="1"><v>46375</v></c><c s="2"><v>46375.75</v></c><c s="3"><v>0.21</v></c></row>',
        },
      }),
    );
    expect(records[0]?.text).toBe('46375 | 2026-12-19 | 2026-12-19 18:00 | 21%');
  });

  it('counts from 1904 in a workbook that does', async () => {
    const { records } = await readXlsx(
      xlsxOf({
        date1904: true,
        styles: '<cellXfs><xf numFmtId="14"/></cellXfs>',
        sheets: { Blad1: '<row r="1"><c s="0"><v>44913</v></c></row>' },
      }),
    );
    expect(records[0]?.text).toBe('2026-12-19');
  });

  it('is not slowed down by a stray cell in the last column', async () => {
    const { records } = await readXlsx(
      xlsxOf({
        sheets: { Blad1: '<row r="1"><c r="A1"><v>1</v></c><c r="XFD1"><v>2</v></c></row>' },
      }),
    );
    expect(records[0]?.text).toBe('1 | | 2');
  });

  it('says so when there is nothing in it', async () => {
    await expect(readXlsx(xlsxOf({ sheets: { Blad1: '' } }))).rejects.toMatchObject({
      reason: 'no_text',
    });
  });
});

describe('number formats', () => {
  it.each([
    [0, undefined, 'number'],
    [44, undefined, 'number'],
    [14, undefined, 'date'],
    [164, 'General', 'number'],
    [164, '#,##0.00 "dagen"', 'number'],
    [164, '_-[$€-x-euro2] * #,##0.00_-', 'number'],
    [164, '[Red]-0.00;0.00', 'number'],
    [164, '0.0%', 'percent'],
    [164, '[$-813]dddd d mmmm yyyy;@', 'date'],
    [164, 'mmm-yy', 'date'],
    [164, 'mm:ss', 'time'],
    [164, 'hh:mm AM/PM', 'time'],
    [164, '[h]:mm', 'duration'],
  ] as const)('format %s %s is a %s', (id, code, meaning) => {
    expect(meaningOf(id, code)).toBe(meaning);
  });

  it('writes a moment to the nearest minute', () => {
    expect(formatNumber(0.770833333333333, 'time')).toBe('18:30');
    expect(formatNumber(1.0625, 'duration')).toBe('25:30');
    expect(formatNumber(46375.99999, 'date_time')).toBe('2026-12-20 00:00');
    expect(formatNumber(-1, 'date')).toBe('-1');
    expect(formatNumber(1, 'date')).toBe('1900-01-01');
    expect(formatNumber(61, 'date')).toBe('1900-03-01');
  });
});

describe('ZipArchive', () => {
  it('refuses a file that unpacks to more than it may', async () => {
    const bytes = xlsxOf({ sheets: { Blad1: ' '.repeat(5_000_000) } });
    expect(bytes.byteLength).toBeLessThan(50_000);
    const archive = await ZipArchive.open(bytes, 1_000_000);
    const readAll = async () => {
      let size = 0;
      for await (const chunk of archive.read('xl/worksheets/sheet1.xml')) size += chunk.byteLength;
      return size;
    };
    await expect(readAll()).rejects.toMatchObject({ reason: 'too_large' });
  });
});
