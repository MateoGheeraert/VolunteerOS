import { SaxesParser } from 'saxes';
import { UnreadableError } from './source-document.js';
import type { ZipArchive } from './zip-archive.js';

export interface XmlHandlers {
  /** Names come without their prefix: `w:p` is `p`, `r:id` is `id`. */
  open?: (name: string, attributes: Readonly<Record<string, string>>) => void;
  close?: (name: string) => void;
  text?: (text: string) => void;
  /** Checked between chunks: true stops reading. */
  done?: () => boolean;
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1);

/**
 * Streams a part of a Word or Excel file through the handlers. Entities a file defines itself are
 * never expanded (saxes doesn't know them), so a document can't blow up or reach outside itself.
 */
export async function readXml(
  archive: ZipArchive,
  path: string,
  handlers: XmlHandlers,
): Promise<void> {
  const parser = new SaxesParser({ position: false });
  // An error in a handler is our bug, not a damaged file: it has to come out as it is.
  let bug: { error: unknown } | null = null;
  const handle = (run: () => void) => {
    try {
      run();
    } catch (error) {
      bug ??= { error };
      throw error;
    }
  };
  parser.on('opentag', (tag) =>
    handle(() => {
      const attributes: Record<string, string> = {};
      for (const [name, value] of Object.entries(tag.attributes)) {
        attributes[localName(name)] = value;
      }
      handlers.open?.(localName(tag.name), attributes);
    }),
  );
  parser.on('closetag', (tag) => handle(() => handlers.close?.(localName(tag.name))));
  parser.on('text', (text) => handle(() => handlers.text?.(text)));
  parser.on('cdata', (text) => handle(() => handlers.text?.(text)));

  const parse = (run: () => void) => {
    try {
      run();
    } catch (error) {
      if (bug) throw bug.error;
      throw new UnreadableError('corrupt', { cause: error });
    }
  };
  const decoder = new TextDecoder('utf-8');
  for await (const chunk of archive.read(path)) {
    parse(() => parser.write(decoder.decode(chunk, { stream: true })));
    if (handlers.done?.()) return;
  }
  parse(() => parser.write(decoder.decode()).close());
}

export interface Relationship {
  /** The last part of its type: `worksheet`, `sharedStrings`, `styles`, `officeDocument`. */
  type: string;
  /** The part's path in the archive. */
  path: string;
}

/** What a part refers to, by id. `null`: the file as a whole. */
export async function readRelationships(
  archive: ZipArchive,
  part: string | null,
): Promise<Map<string, Relationship>> {
  const slash = part?.lastIndexOf('/') ?? -1;
  const folder = part?.slice(0, slash + 1) ?? '';
  const path = `${folder}_rels/${part?.slice(slash + 1) ?? ''}.rels`;
  const relationships = new Map<string, Relationship>();
  if (!archive.has(path)) return relationships;
  await readXml(archive, path, {
    open: (name, { Id, Type, Target, TargetMode }) => {
      if (name !== 'Relationship' || !Id || !Type || !Target || TargetMode === 'External') return;
      relationships.set(Id, {
        type: Type.slice(Type.lastIndexOf('/') + 1),
        path: resolvePath(folder, Target),
      });
    },
  });
  return relationships;
}

/** The part the file is about: `word/document.xml`, `xl/workbook.xml`. */
export async function mainPart(archive: ZipArchive): Promise<string> {
  const relationships = await readRelationships(archive, null);
  const main = [...relationships.values()].find(({ type }) => type === 'officeDocument');
  if (!main) throw new UnreadableError('corrupt');
  return main.path;
}

/** "/xl/a.xml" from the root; "../a.xml" and "a.xml" from the folder. */
function resolvePath(folder: string, target: string): string {
  const steps = target.startsWith('/') ? [] : folder.split('/').filter(Boolean);
  for (const step of target.split('/')) {
    if (step === '..') steps.pop();
    else if (step && step !== '.') steps.push(step);
  }
  return steps.join('/');
}
