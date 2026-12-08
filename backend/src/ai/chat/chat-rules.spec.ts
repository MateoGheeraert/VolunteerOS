import { describe, expect, it } from 'vitest';
import {
  CHAT_LIMITS,
  conversationTitle,
  editionChain,
  historyForModel,
  turnAllowed,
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
      { role: 'assistant', content: '', status: 'failed' },
      message(2, 'user'),
      message(3, 'assistant'),
      message(4, 'user'),
      { role: 'assistant', content: '', status: 'answering' },
    ]);
    expect(history).toEqual([
      { role: 'user', content: 'user 2' },
      { role: 'assistant', content: 'assistant 3' },
      { role: 'user', content: 'user 4' },
    ]);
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
