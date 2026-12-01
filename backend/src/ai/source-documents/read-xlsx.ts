import { mainPart, readRelationships, readXml } from './office-xml.js';
import { joinCells, RecordCollector, type ReadRecords } from './source-document.js';
import { formatNumber, meaningOf, type NumberMeaning } from './xlsx-values.js';
import { ZipArchive } from './zip-archive.js';

interface Workbook {
  date1904: boolean;
  sheets: { name: string; path: string }[];
  sharedStrings: string[];
  /** What a number means, per cell style. */
  styles: NumberMeaning[];
}

/**
 * An Excel workbook as the rows of all its sheets, hidden ones included, in order and with the
 * row numbers Excel shows. Formulas are read as their last result; errors (`#REF!`) are left out.
 */
export async function readXlsx(bytes: Uint8Array): Promise<ReadRecords> {
  const archive = await ZipArchive.open(bytes);
  const workbook = await readWorkbook(archive);
  const collector = new RecordCollector();
  for (const sheet of workbook.sheets) {
    if (collector.full) break;
    await readSheet(archive, workbook, sheet, collector);
  }
  return collector.result();
}

async function readWorkbook(archive: ZipArchive): Promise<Workbook> {
  const part = await mainPart(archive);
  const relationships = await readRelationships(archive, part);
  const sheets: Workbook['sheets'] = [];
  let date1904 = false;
  await readXml(archive, part, {
    open: (name, attributes) => {
      if (name === 'workbookPr') date1904 = isTrue(attributes.date1904);
      if (name !== 'sheet' || !attributes.id) return;
      const target = relationships.get(attributes.id);
      // The other kinds hold only a chart or a macro.
      if (target?.type !== 'worksheet') return;
      sheets.push({ name: attributes.name ?? `${sheets.length + 1}`, path: target.path });
    },
  });
  const pathOf = (type: string) =>
    [...relationships.values()].find((relationship) => relationship.type === type)?.path;
  return {
    date1904,
    sheets,
    sharedStrings: await readSharedStrings(archive, pathOf('sharedStrings')),
    styles: await readStyles(archive, pathOf('styles')),
  };
}

const isTrue = (value: string | undefined): boolean => value === '1' || value === 'true';

/** The texts that cells refer to by number. */
async function readSharedStrings(archive: ZipArchive, path?: string): Promise<string[]> {
  const strings: string[] = [];
  if (!path || !archive.has(path)) return strings;
  const text = new RichText();
  await readXml(archive, path, {
    open: (name) => {
      if (name === 'si') text.reset();
      text.open(name);
    },
    close: (name) => {
      text.close(name);
      if (name === 'si') strings.push(text.value);
    },
    text: (chunk) => text.add(chunk),
  });
  return strings;
}

async function readStyles(archive: ZipArchive, path?: string): Promise<NumberMeaning[]> {
  const styles: NumberMeaning[] = [];
  if (!path || !archive.has(path)) return styles;
  const codes = new Map<number, string>();
  let inCellStyles = false;
  await readXml(archive, path, {
    open: (name, { numFmtId, formatCode }) => {
      const id = Number(numFmtId ?? 0);
      if (name === 'cellXfs') inCellStyles = true;
      if (name === 'numFmt' && formatCode !== undefined) codes.set(id, formatCode);
      if (name === 'xf' && inCellStyles) styles.push(meaningOf(id, codes.get(id)));
    },
    close: (name) => {
      if (name === 'cellXfs') inCellStyles = false;
    },
  });
  return styles;
}

async function readSheet(
  archive: ZipArchive,
  { date1904, sharedStrings, styles }: Workbook,
  sheet: Workbook['sheets'][number],
  collector: RecordCollector,
): Promise<void> {
  const inlineText = new RichText();
  let row = 0;
  let cells: string[] = [];
  let column = -1;
  let type = 'n';
  let style = 0;
  let value = '';
  let inValue = false;

  const cellText = (): string => {
    switch (type) {
      case 's':
        return sharedStrings[Number(value)] ?? '';
      case 'inlineStr':
        return inlineText.value;
      case 'b':
        return isTrue(value) ? 'ja' : 'nee';
      case 'e':
        return '';
      case 'n':
        return value ? formatNumber(Number(value), styles[style] ?? 'number', date1904) : '';
      default:
        // `str`: the text of a formula. `d`: a date as text.
        return value;
    }
  };

  await readXml(archive, sheet.path, {
    open: (name, attributes) => {
      inlineText.open(name);
      if (name === 'row') {
        row = attributes.r ? Number(attributes.r) : row + 1;
        cells = [];
        column = -1;
      } else if (name === 'c') {
        column = attributes.r ? columnOf(attributes.r) : column + 1;
        type = attributes.t ?? 'n';
        style = Number(attributes.s ?? 0);
        value = '';
        inlineText.reset();
      } else if (name === 'v') {
        inValue = true;
      }
    },
    close: (name) => {
      inlineText.close(name);
      if (name === 'v') inValue = false;
      else if (name === 'c') cells[column] = cellText();
      else if (name === 'row') {
        collector.add({ type: 'sheet_row', sheet: sheet.name, row }, joinCells(cells));
      }
    },
    text: (chunk) => {
      if (inValue) value += chunk;
      inlineText.add(chunk);
    },
    done: () => collector.full,
  });
}

/** The column of a cell, counted from 0: "C14" is 2. */
function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]{0,3}/i.exec(reference)?.[0].toUpperCase() ?? '') {
    column = column * 26 + letter.charCodeAt(0) - 64;
  }
  return Math.max(column - 1, 0);
}

/** A text in pieces that each have their own formatting. */
class RichText {
  value = '';
  private inText = false;
  /** Pronunciation help in Japanese files: not part of the text. */
  private inPhonetic = false;

  reset(): void {
    this.value = '';
  }

  open(name: string): void {
    if (name === 'rPh') this.inPhonetic = true;
    if (name === 't') this.inText = true;
  }

  close(name: string): void {
    if (name === 'rPh') this.inPhonetic = false;
    if (name === 't') this.inText = false;
  }

  add(text: string): void {
    if (this.inText && !this.inPhonetic) this.value += text;
  }
}
