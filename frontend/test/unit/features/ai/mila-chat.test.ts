import { describe, expect, it } from 'vitest';
import type { MilaChatSource } from '@/api/generated/types.gen';
import { answerParts, readLines, sourceHref, streamingText } from '@/features/mila-chat/chat-view';

const EVENT = '11111111-1111-4111-8111-111111111111';
const source = (ref: string, type: MilaChatSource['type'], id = 'abc'): MilaChatSource => ({
  ref,
  type,
  id,
  eventId: EVENT,
  label: `Label ${ref}`,
});

describe('a source links to its item', () => {
  it.each([
    [source('E1', 'event', EVENT), `/events/${EVENT}`],
    [source('T1', 'task'), `/events/${EVENT}/tasks`],
    [source('G1', 'team'), `/events/${EVENT}/planning`],
    [source('S1', 'shift'), `/events/${EVENT}/planning`],
    [source('B1', 'budget_entry', 'b-1'), `/events/${EVENT}/budget?entry=b-1`],
    [source('L1', 'supplier', 'l-1'), '/suppliers/l-1'],
    [source('F1', 'upload'), `/events/${EVENT}/files`],
    [source('A1', 'activity'), `/events/${EVENT}`],
  ])('%o → %s', (given, href) => {
    expect(sourceHref(given)).toBe(href);
  });
});

describe("Mila's answer, as text and source chips", () => {
  const sources = [source('B1', 'budget_entry'), source('T3', 'task')];

  it('puts a chip where a marker was', () => {
    expect(answerParts('Het bier kost € 480 [B1]. Klaar.', sources)).toEqual([
      { kind: 'text', text: 'Het bier kost € 480' },
      { kind: 'source', source: sources[0] },
      { kind: 'text', text: '. Klaar.' },
    ]);
  });

  it('reads several refs in one marker, and drops the ones it has no source for', () => {
    expect(answerParts('Zie [B1, X9, T3]', sources)).toEqual([
      { kind: 'text', text: 'Zie' },
      { kind: 'source', source: sources[0] },
      { kind: 'source', source: sources[1] },
    ]);
  });

  it('leaves text without markers alone', () => {
    expect(answerParts('Dag!', [])).toEqual([{ kind: 'text', text: 'Dag!' }]);
  });
});

describe('her answer while it streams', () => {
  it('hides markers, also one that is still arriving', () => {
    expect(streamingText('Het bier [B1] kost')).toBe('Het bier kost');
    expect(streamingText('Het bier kost € 480 [B')).toBe('Het bier kost € 480');
    expect(streamingText('In [2025] niet')).toBe('In [2025] niet');
  });
});

describe('reading the answer stream', () => {
  it('returns the complete lines and keeps the rest for the next chunk', () => {
    expect(readLines('{"a":1}\n{"b":2}\n{"c"')).toEqual({
      lines: ['{"a":1}', '{"b":2}'],
      rest: '{"c"',
    });
    expect(readLines('\n\n')).toEqual({ lines: [], rest: '' });
  });
});
