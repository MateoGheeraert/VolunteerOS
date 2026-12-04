import Papa from 'papaparse';
import {
  joinCells,
  RecordCollector,
  UnreadableError,
  type ReadRecords,
} from './source-document.js';

/** A text file as its lines. Empty lines are left out, but keep their number. */
export function readTxt(bytes: Uint8Array): ReadRecords {
  const collector = new RecordCollector();
  for (const [index, line] of decodeText(bytes)
    .split(/\r\n|\r|\n/)
    .entries()) {
    if (collector.full) break;
    collector.add({ type: 'line', line: index + 1 }, line);
  }
  return collector.result();
}

/** A CSV file as its rows. Empty rows are left out, but keep their number. */
export function readCsv(bytes: Uint8Array): ReadRecords {
  const collector = new RecordCollector();
  let text = decodeText(bytes);
  // Excel's way of naming the separator; it doesn't show this line as a row.
  const named = /^sep=(.)(?:\r\n|\r|\n)/i.exec(text);
  if (named) text = text.slice(named[0].length);

  let row = 0;
  Papa.parse<string[]>(text, {
    delimiter: named?.[1] ?? findSeparator(text),
    step: ({ data }, parser) => {
      collector.add({ type: 'row', row: ++row }, joinCells(data));
      if (collector.full) parser.abort();
    },
  });
  return collector.result();
}

/** What may separate the cells, the likeliest in Belgium first. */
const SEPARATORS = [';', '\t', ',', '|'];
const SAMPLE_LINES = 20;

/**
 * The separator that stands in the most of the first lines, outside quotes. Not Papa's own guess:
 * that takes the decimal commas of a Belgian file for separators.
 */
function findSeparator(text: string): string {
  const lines = text
    .slice(0, 50_000)
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim())
    .slice(0, SAMPLE_LINES)
    .map((line) => line.replace(/"[^"]*"/g, ''));
  const linesWith = (separator: string) => lines.filter((line) => line.includes(separator)).length;
  const most = Math.max(...SEPARATORS.map(linesWith));
  return SEPARATORS.find((separator) => linesWith(separator) === most) ?? ';';
}

/**
 * The text in its own encoding: UTF-16 when the file says so, UTF-8 when it is valid, else
 * Windows-1252, which a Belgian Excel writes its plain CSV files in.
 */
export function decodeText(bytes: Uint8Array): string {
  const text = new TextDecoder(encodingOf(bytes)).decode(bytes);
  // Text has no NUL: this is a binary file with another name.
  if (text.includes('\0')) throw new UnreadableError('corrupt');
  return text;
}

function encodingOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}
