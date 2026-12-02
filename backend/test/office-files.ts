import { strToU8, zipSync } from 'fflate';

/**
 * Small Word and Excel files for tests, written out as the parts Office would write. `fflate` is a
 * dev dependency for this only: the app reads zips with `yauzl`, which can't write them.
 */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships';
const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** A zip with these parts. */
export const zipOf = (parts: Record<string, string>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, strToU8(xml)])));

const relationships = (targets: { id: string; type: string; target: string }[]): string =>
  `${XML}<Relationships xmlns="${PACKAGE}">${targets
    .map(
      ({ id, type, target }) =>
        `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`;

/** A Word document around this body (`<w:p>…</w:p>`). */
export const docxOf = (body: string): Uint8Array =>
  zipOf({
    '_rels/.rels': relationships([
      { id: 'rId1', type: 'officeDocument', target: 'word/document.xml' },
    ]),
    'word/document.xml': `${XML}<w:document xmlns:w="${WORD}" xmlns:mc="mc" xmlns:wps="wps"><w:body>${body}</w:body></w:document>`,
  });

/** A paragraph with this text. */
export const paragraph = (text: string): string => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

export interface WorkbookParts {
  /** Per sheet, the `<row>…</row>` elements. */
  sheets: Record<string, string>;
  /** The `<si>…</si>` elements. */
  sharedStrings?: string;
  /** The inside of `<styleSheet>`. */
  styles?: string;
  date1904?: boolean;
}

/** An Excel workbook with these sheets. */
export function xlsxOf({ sheets, sharedStrings = '', styles = '', date1904 }: WorkbookParts) {
  const names = Object.keys(sheets);
  return zipOf({
    '_rels/.rels': relationships([
      { id: 'rId1', type: 'officeDocument', target: 'xl/workbook.xml' },
    ]),
    'xl/workbook.xml': `${XML}<workbook xmlns="${SHEET}" xmlns:r="${OFFICE}"><workbookPr${
      date1904 ? ' date1904="1"' : ''
    }/><sheets>${names
      .map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="sheet${i + 1}"/>`)
      .join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relationships([
      ...names.map((_, i) => ({
        id: `sheet${i + 1}`,
        type: 'worksheet',
        target: `worksheets/sheet${i + 1}.xml`,
      })),
      { id: 'strings', type: 'sharedStrings', target: '/xl/sharedStrings.xml' },
      { id: 'styles', type: 'styles', target: 'styles.xml' },
    ]),
    'xl/sharedStrings.xml': `${XML}<sst xmlns="${SHEET}">${sharedStrings}</sst>`,
    'xl/styles.xml': `${XML}<styleSheet xmlns="${SHEET}">${styles}</styleSheet>`,
    ...Object.fromEntries(
      names.map((name, i) => [
        `xl/worksheets/sheet${i + 1}.xml`,
        `${XML}<worksheet xmlns="${SHEET}"><sheetData>${sheets[name]}</sheetData></worksheet>`,
      ]),
    ),
  });
}
