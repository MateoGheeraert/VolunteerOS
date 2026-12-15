import { describe, expect, it } from 'vitest';
import {
  CHAT_LIMITS,
  conversationTitle,
  editionChain,
  historyForModel,
  mayFallBack,
  staleBefore,
  turnAllowed,
  turnFailure,
} from './chat-rules.js';

describe('editionChain', () => {
  const editions = [
    { id: '2026', previousEditionId: '2025' },
    { id: '2025', previousEditionId: '2024' },
    { id: '2024', previousEditionId: null },
    { id: 'other', previousEditionId: null },
  ];

  it('walks from the event back through every previous edition', () => {
    expect(editionChain('2026', editions).map((edition) => edition.id)).toEqual([
      '2026',
      '2025',
      '2024',
    ]);
  });

  it('stops at an edition that is not there (deleted, or in another organization)', () => {
    expect(
      editionChain('2026', [{ id: '2026', previousEditionId: 'gone' }]).map((e) => e.id),
    ).toEqual(['2026']);
  });

  it('stops instead of looping when the links go round', () => {
    const loop = [
      { id: 'a', previousEditionId: 'b' },
      { id: 'b', previousEditionId: 'a' },
    ];
    expect(editionChain('a', loop).map((edition) => edition.id)).toEqual(['a', 'b']);
  });

  it('is empty when the event itself is not there', () => {
    expect(editionChain('missing', editions)).toEqual([]);
  });
});

describe('historyForModel', () => {
  const message = (n: number, role: 'user' | 'assistant', status = 'done' as const) => ({
    id: `m${n}`,
    role,
    content: `${role} ${n} [T1]`,
    status,
  });

  it('sends the last 20 finished messages, oldest first, without their markers', () => {
    const messages = Array.from({ length: 24 }, (_, n) =>
      message(n, n % 2 === 0 ? 'user' : 'assistant'),
    );
    const history = historyForModel(messages);
    expect(history).toHaveLength(CHAT_LIMITS.historyMessages);
    expect(history[0]).toEqual({ role: 'user', content: 'user 4' });
    expect(history.at(-1)).toEqual({ role: 'assistant', content: 'assistant 23' });
  });

  it('leaves out questions she could not answer, with their failed answers', () => {
    const history = historyForModel([
      message(1, 'user'),
      { id: 'f1', role: 'assistant', content: '', status: 'failed' },
      message(2, 'user'),
      message(3, 'assistant'),
      message(4, 'user'),
      { id: 'a5', role: 'assistant', content: '', status: 'answering' },
    ]);
    expect(history).toEqual([
      { role: 'user', content: 'user 2' },
      { role: 'assistant', content: 'assistant 3' },
      { role: 'user', content: 'user 4' },
    ]);
  });

  it('starts with a question, not with an answer whose question fell outside the window', () => {
    // 11 turns and the new question: the last 20 would start with an answer.
    const messages = [
      ...Array.from({ length: 22 }, (_, n) => message(n, n % 2 === 0 ? 'user' : 'assistant')),
      message(22, 'user'),
      { id: 'a23', role: 'assistant' as const, content: '', status: 'answering' as const },
    ];
    const history = historyForModel(messages);
    expect(history[0]?.role).toBe('user');
    expect(history).toHaveLength(CHAT_LIMITS.historyMessages - 1);
    expect(history.at(-1)).toEqual({ role: 'user', content: 'user 22' });
  });

  it('follows an answer with a line per proposal block it started', () => {
    const history = historyForModel(
      [message(1, 'user'), message(2, 'assistant')],
      new Map([
        [
          'm2',
          [
            '(Voorstellen voor taken: 2: 1 aanvaard, 1 open)',
            '(Voorstellen voor de begroting: nog bezig)',
          ],
        ],
      ]),
    );
    expect(history.at(-1)).toEqual({
      role: 'assistant',
      content:
        'assistant 2\n\n(Voorstellen voor taken: 2: 1 aanvaard, 1 open)\n\n(Voorstellen voor de begroting: nog bezig)',
    });
  });
});

describe('turnFailure', () => {
  it('is nothing when she answered', () => {
    expect(turnFailure({ text: 'De tent kostte € 400 [B1].', finishReason: 'stop' })).toBeNull();
  });

  it('is the step limit when she was still reading, also after a first sentence', () => {
    expect(turnFailure({ text: '', finishReason: 'tool-calls' })).toBe('step_limit');
    expect(turnFailure({ text: 'Ik kijk even in de begroting…', finishReason: 'tool-calls' })).toBe(
      'step_limit',
    );
  });

  it('is a failure when she said nothing', () => {
    expect(turnFailure({ text: '  ', finishReason: 'stop' })).toBe('failed');
  });
});

describe('mayFallBack', () => {
  it('lets the other provider try when the first said nothing', () => {
    expect(mayFallBack({ text: '', stopped: false })).toBe(true);
  });

  it('not once she said something, nor when the turn was stopped or timed out', () => {
    expect(mayFallBack({ text: 'Ik kijk', stopped: false })).toBe(false);
    expect(mayFallBack({ text: '', stopped: true })).toBe(false);
  });
});

describe('staleBefore', () => {
  it('leaves a whole turn, and a minute more, before an answer counts as stale', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    expect(now.getTime() - staleBefore(now).getTime()).toBe(CHAT_LIMITS.turnTimeoutMs + 60_000);
  });
});

describe('turnAllowed', () => {
  it('allows 60 turns per organization per hour, not the 61st', () => {
    expect(turnAllowed(59)).toBe(true);
    expect(turnAllowed(60)).toBe(false);
  });
});

describe('conversationTitle', () => {
  it('is the question itself when it is short', () => {
    expect(conversationTitle('  Wat ontbreekt er nog?  ')).toBe('Wat ontbreekt er nog?');
  });

  it('cuts a long question at a word, within 60 characters', () => {
    expect(
      conversationTitle(
        'Wat betaalden we vorig jaar voor de tent en hoeveel vrijwilligers stonden er aan de bar?',
      ),
    ).toBe('Wat betaalden we vorig jaar voor de tent en hoeveel…');
  });

  it('puts a long question on one line', () => {
    expect(conversationTitle('Eerste regel\ntweede regel')).toBe('Eerste regel tweede regel');
  });
});
