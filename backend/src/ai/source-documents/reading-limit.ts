import { MAX_SOURCE_CHARACTERS, type ReadRecords, type SourceRecord } from './source-document.js';

const lengthOf = (records: readonly SourceRecord[]): number =>
  records.reduce((total, record) => total + record.text.length, 0);

/**
 * Divides what Mila may read over the files: each gets an equal share, and what a short file
 * leaves over goes to the longer ones. Files are cut between records and come back in the order
 * they were given. Pure.
 */
export function divideReading(
  files: readonly ReadRecords[],
  limit = MAX_SOURCE_CHARACTERS,
): ReadRecords[] {
  const shortestFirst = files
    .map((file, index) => ({ file, index, length: lengthOf(file.records) }))
    .sort((a, b) => a.length - b.length);
  const divided: ReadRecords[] = [];
  let left = limit;
  for (const [position, { file, index }] of shortestFirst.entries()) {
    const taken = takeUpTo(file, Math.floor(left / (shortestFirst.length - position)));
    left -= lengthOf(taken.records);
    divided[index] = taken;
  }
  return divided;
}

function takeUpTo({ records, complete }: ReadRecords, limit: number): ReadRecords {
  let used = 0;
  let count = 0;
  for (const { text } of records) {
    if (used + text.length > limit) break;
    used += text.length;
    count++;
  }
  return { records: records.slice(0, count), complete: complete && count === records.length };
}
