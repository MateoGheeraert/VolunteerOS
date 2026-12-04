import { mainPart, readXml } from './office-xml.js';
import { joinCells, RecordCollector, type ReadRecords } from './source-document.js';
import { ZipArchive } from './zip-archive.js';

/** Text that isn't part of the document as the reader sees it. */
const SKIPPED = new Set([
  // Removed or moved away with "track changes" on.
  'del',
  'moveFrom',
  // The same text box again, for old versions of Word.
  'Fallback',
]);

/** A table row being read: the texts of each of its cells. */
type OpenRow = string[][];

/**
 * A Word document as its paragraphs and the rows of its tables, in order. Empty paragraphs don't
 * count. Headers, footers, notes and comments are left out; tracked changes are read as accepted.
 */
export async function readDocx(bytes: Uint8Array): Promise<ReadRecords> {
  const archive = await ZipArchive.open(bytes);
  const collector = new RecordCollector();

  /** The paragraphs being read, innermost last: a text box stands inside another paragraph. */
  const paragraphs: string[] = [];
  /** The table rows being read, innermost last: a table can stand inside a cell. */
  const rows: OpenRow[] = [];
  let paragraph = 0;
  let table = 0;
  let row = 0;
  let tableDepth = 0;
  let skipping = 0;
  let inText = false;

  const addText = (text: string) => {
    if (paragraphs.length > 0) paragraphs[paragraphs.length - 1] += text;
  };
  /** Text in a table cell belongs to that row. False when it doesn't stand in a cell. */
  const addToCell = (text: string): boolean => {
    const cell = rows.at(-1)?.at(-1);
    if (!cell) return false;
    if (text.trim()) cell.push(text);
    return true;
  };

  await readXml(archive, await mainPart(archive), {
    open: (name) => {
      if (SKIPPED.has(name)) skipping++;
      if (skipping > 0) return;
      switch (name) {
        case 'p':
          paragraphs.push('');
          break;
        case 't':
          inText = true;
          break;
        case 'tab':
        case 'br':
        case 'cr':
          addText(' ');
          break;
        case 'noBreakHyphen':
          addText('-');
          break;
        case 'tbl':
          if (tableDepth++ === 0) {
            table++;
            row = 0;
          }
          break;
        case 'tr':
          rows.push([]);
          break;
        case 'tc':
          rows.at(-1)?.push([]);
          break;
      }
    },
    close: (name) => {
      if (SKIPPED.has(name)) {
        skipping--;
        return;
      }
      if (skipping > 0) return;
      switch (name) {
        case 't':
          inText = false;
          break;
        case 'p': {
          const text = paragraphs.pop() ?? '';
          if (addToCell(text) || !text.trim()) break;
          collector.add({ type: 'paragraph', paragraph: ++paragraph }, text);
          break;
        }
        case 'tr': {
          const cells = rows.pop() ?? [];
          const text = joinCells(cells.map((texts) => texts.join(' ')));
          if (addToCell(text)) break;
          collector.add({ type: 'table_row', table, row: ++row }, text);
          break;
        }
        case 'tbl':
          tableDepth--;
          break;
      }
    },
    text: (text) => {
      if (inText && skipping === 0) addText(text);
    },
    done: () => collector.full,
  });
  return collector.result();
}
