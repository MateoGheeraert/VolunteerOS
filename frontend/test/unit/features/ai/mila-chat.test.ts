import { describe, expect, it } from 'vitest';
import type { MilaChatSource } from '@/api/generated/types.gen';
import {
  answerMarkdown,
  blockFeature,
  blocksByMessage,
  changeHref,
  changeStatus,
  decidedLabel,
  dropReason,
  isLongText,
  isSourceLink,
  sourceHref,
  streamingText,
  toChatMessages,
} from '@/features/mila-chat/chat-view';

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
    [source('T1', 'task', 't-1'), `/events/${EVENT}/tasks?task=t-1`],
    [source('G1', 'team', 'g-1'), `/events/${EVENT}/planning?team=g-1`],
    [source('S1', 'shift', 's-1'), `/events/${EVENT}/planning?shift=s-1`],
    [source('B1', 'budget_entry', 'b-1'), `/events/${EVENT}/budget?entry=b-1`],
    [source('L1', 'supplier', 'l-1'), '/suppliers/l-1'],
    [source('F1', 'upload'), `/events/${EVENT}/files`],
    [source('A1', 'activity'), `/events/${EVENT}`],
  ])('%o → %s', (given, href) => {
    expect(sourceHref(given)).toBe(href);
  });
});

describe("Mila's answer, with her sources as links the chat shows as chips", () => {
  const sources = [source('B1', 'budget_entry', 'b-1'), source('T3', 'task')];

  it('puts a link to the item where a marker was', () => {
    expect(answerMarkdown('Het bier kost € 480 [B1]. Klaar.', sources)).toBe(
      `Het bier kost € 480 [Label B1](/events/${EVENT}/budget?entry=b-1). Klaar.`,
    );
  });

  it('reads several refs in one marker, and drops the ones it has no source for', () => {
    expect(answerMarkdown('Zie [B1, X9, T3]', sources)).toBe(
      `Zie [Label B1](/events/${EVENT}/budget?entry=b-1) [Label T3](/events/${EVENT}/tasks?task=abc)`,
    );
  });

  it("keeps a label's brackets from breaking the link", () => {
    const odd = { ...source('B1', 'budget_entry', 'b-1'), label: 'Tent [groot]' };
    expect(answerMarkdown('Zie [B1]', [odd])).toBe(
      `Zie [Tent \\[groot\\]](/events/${EVENT}/budget?entry=b-1)`,
    );
  });

  it('tells her source links from other links', () => {
    expect(isSourceLink(`/events/${EVENT}/tasks`)).toBe(true);
    expect(isSourceLink('/suppliers/l-1')).toBe(true);
    expect(isSourceLink('https://example.com')).toBe(false);
    expect(isSourceLink('//example.com')).toBe(false);
  });
});

describe('a stored conversation, as chat messages', () => {
  it('gives a question its text and an answer its saved form', () => {
    const answer = {
      id: 'a',
      role: 'assistant' as const,
      content: 'Dag',
      sources: [],
      status: 'done' as const,
      failureReason: null,
      createdAt: '2026-12-08T10:00:00.000Z',
      proposals: [],
    };
    expect(
      toChatMessages([{ ...answer, id: 'q', role: 'user', content: 'Hallo' }, answer]),
    ).toEqual([
      { id: 'q', role: 'user', parts: [{ type: 'text', text: 'Hallo' }] },
      { id: 'a', role: 'assistant', parts: [{ type: 'data-answer', id: 'answer', data: answer }] },
    ]);
  });
});

describe('her answer while it streams', () => {
  it('hides markers, also one that is still arriving', () => {
    expect(streamingText('Het bier [B1] kost')).toBe('Het bier kost');
    expect(streamingText('Het bier kost € 480 [B')).toBe('Het bier kost € 480');
    expect(streamingText('In [2025] niet')).toBe('In [2025] niet');
  });
});

describe('proposal blocks', () => {
  it('shows a block only for the features she starts from the chat', () => {
    expect(blockFeature('shift_suggestions')).toBe('shift_suggestions');
    expect(blockFeature('task_suggestions')).toBe('task_suggestions');
    expect(blockFeature('allocation')).toBeNull();
    expect(blockFeature('document_review')).toBeNull();
  });

  it('labels a decided proposal, and none while it is open', () => {
    expect(decidedLabel('pending')).toBeNull();
    expect(decidedLabel('accepted')).toBe('accepted');
    expect(decidedLabel('rejected')).toBe('rejected');
    expect(decidedLabel('dismissed_stale')).toBe('replaced');
  });

  it('takes each answer its blocks as the page loaded them', () => {
    const block = {
      run: {
        id: 'r',
        feature: 'budget_review' as const,
        trigger: 'on_demand' as const,
        status: 'queued' as const,
        failureReason: null,
        dropped: [],
        createdAt: '2026-12-09T10:00:00.000Z',
        finishedAt: null,
      },
      proposals: [],
    };
    const message = {
      id: 'a',
      role: 'assistant' as const,
      content: 'Ik kijk je begroting na.',
      sources: [],
      status: 'done' as const,
      failureReason: null,
      createdAt: '2026-12-09T10:00:00.000Z',
      proposals: [block],
    };
    const blocks = blocksByMessage([message, { ...message, id: 'b', proposals: [] }]);
    expect(blocks.get('a')).toEqual([block]);
    expect(blocks.get('b')).toEqual([]);
    expect(blocks.get('c')).toBeUndefined();
  });
});

describe('why a run left something out', () => {
  it('is a reason the chat has words for, or "other"', () => {
    expect(dropReason('exists')).toBe('exists');
    expect(dropReason('outside_hours')).toBe('outside_hours');
    expect(dropReason('something_new')).toBe('other');
  });
});

describe('her changes (card 152)', () => {
  const change = {
    op: 'update' as const,
    itemType: 'task' as const,
    itemId: 'task-1',
    itemName: 'Tent huren',
    changes: [],
    notes: [],
  };

  it('calls a change closed because the item moved on outdated', () => {
    expect(changeStatus('dismissed_stale')).toBe('outdated');
    expect(changeStatus('accepted')).toBe('accepted');
    expect(changeStatus('pending')).toBeNull();
  });

  it('opens the item the change is about', () => {
    expect(changeHref('ev', change)).toBe('/events/ev/tasks?task=task-1');
    expect(changeHref('ev', { ...change, itemType: 'supplier', itemId: null, op: 'create' })).toBe(
      '/suppliers',
    );
    expect(changeHref('ev', { ...change, itemType: 'label' })).toBe('/events/ev/tasks');
  });

  it('shows long text as the new version, short values as old → new', () => {
    const field = { field: 'dueDate', label: 'Deadline', from: null, to: null };
    expect(isLongText({ ...field, fromText: 'za 12 dec 2026', toText: 'za 19 dec 2026' })).toBe(
      false,
    );
    expect(isLongText({ ...field, fromText: '—', toText: 'Eerste lijn\nTweede lijn' })).toBe(true);
  });
});
