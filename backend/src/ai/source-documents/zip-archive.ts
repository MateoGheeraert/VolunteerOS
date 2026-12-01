import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';
import { UnreadableError } from './source-document.js';

/** A Word or Excel file that unpacks to more than this is refused: a zip can hide gigabytes. */
export const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;
/** Office files have a few dozen parts, and one more per image. */
const MAX_ENTRIES = 5_000;

/** The start of an OLE file: an old .doc or .xls, or a password-protected .docx or .xlsx. */
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
/** The stream a password-protected Office file keeps its contents in. */
const ENCRYPTED_PACKAGE = Buffer.from('EncryptedPackage', 'utf16le');

/**
 * The parts of a Word or Excel file. Parts are streamed, so what isn't needed is never unpacked,
 * and everything that is unpacked counts towards one limit.
 */
export class ZipArchive {
  private unpacked = 0;

  private constructor(
    private readonly zip: ZipFile,
    private readonly entries: ReadonlyMap<string, Entry>,
    private readonly maxUnpackedBytes: number,
  ) {}

  static async open(bytes: Uint8Array, maxUnpackedBytes = MAX_UNPACKED_BYTES): Promise<ZipArchive> {
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (buffer.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) {
      throw new UnreadableError(buffer.includes(ENCRYPTED_PACKAGE) ? 'password' : 'not_supported');
    }
    try {
      const zip = await fromBufferPromise(buffer, { lazyEntries: true, autoClose: false });
      if (zip.entryCount > MAX_ENTRIES) throw new UnreadableError('too_large');
      const entries = new Map<string, Entry>();
      // Part names are compared ignoring case, as Office does.
      for await (const entry of zip.eachEntry()) entries.set(entry.fileName.toLowerCase(), entry);
      return new ZipArchive(zip, entries, maxUnpackedBytes);
    } catch (error) {
      throw asUnreadable(error);
    }
  }

  has(path: string): boolean {
    return this.entries.has(path.toLowerCase());
  }

  /** The part's bytes, unpacked as they are read; leaving the loop early stops the unpacking. */
  async *read(path: string): AsyncGenerator<Uint8Array, void, undefined> {
    const entry = this.entries.get(path.toLowerCase());
    if (!entry) throw new UnreadableError('corrupt');
    if (entry.isEncrypted()) throw new UnreadableError('password');
    const stream = await this.zip.openReadStreamPromise(entry).catch((error: unknown) => {
      throw asUnreadable(error);
    });
    const chunks = stream.iterator() as AsyncIterator<Uint8Array>;
    try {
      for (;;) {
        const next = await chunks.next().catch((error: unknown) => {
          throw asUnreadable(error);
        });
        if (next.done) return;
        this.unpacked += next.value.byteLength;
        if (this.unpacked > this.maxUnpackedBytes) throw new UnreadableError('too_large');
        yield next.value;
      }
    } finally {
      stream.destroy();
    }
  }
}

/** Anything the zip library throws means the file is damaged. */
const asUnreadable = (error: unknown): UnreadableError =>
  error instanceof UnreadableError ? error : new UnreadableError('corrupt', { cause: error });
