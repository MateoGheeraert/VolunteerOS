import { describe, expect, it } from 'vitest';
import { RefRegistry, resolveMarkers, stripMarkers } from './chat-refs.js';

const EVENT = 'ev-2026';
const tent = { type: 'task', id: 'task-tent', eventId: EVENT, label: 'Tent huren' } as const;
const bar = { type: 'team', id: 'team-bar', eventId: EVENT, label: 'Bar' } as const;
const beer = { type: 'budget_entry', id: 'b-bier', eventId: EVENT, label: 'Bier' } as const;

describe('RefRegistry', () => {
  it('numbers records per kind, with a letter per kind', () => {
    const refs = new RefRegistry();
    expect(refs.add(tent)).toBe('T1');
    expect(refs.add({ ...tent, id: 'task-2', label: 'Flyers' })).toBe('T2');
    expect(refs.add(bar)).toBe('G1');
    expect(refs.add(beer)).toBe('B1');
  });

  it('gives the same record the same ref when a second tool returns it', () => {
    const refs = new RefRegistry();
    expect(refs.add(tent)).toBe('T1');
    expect(refs.add(tent)).toBe('T1');
  });
});

describe('resolveMarkers', () => {
  it('turns her markers into the records they point to, in the order she cites them', () => {
    const refs = new RefRegistry();
    refs.add(tent);
    refs.add(beer);
    const { text, sources } = resolveMarkers(
      'Het bier kostte €480 [B1]. De tent is nog niet gehuurd [T1].',
      refs,
    );
    expect(text).toBe('Het bier kostte €480 [B1]. De tent is nog niet gehuurd [T1].');
    expect(sources).toEqual([
      { ref: 'B1', type: 'budget_entry', id: 'b-bier', eventId: EVENT, label: 'Bier' },
      { ref: 'T1', type: 'task', id: 'task-tent', eventId: EVENT, label: 'Tent huren' },
    ]);
  });

  it('drops a marker that points to a record no tool returned', () => {
    const refs = new RefRegistry();
    refs.add(tent);
    const { text, sources } = resolveMarkers('Vorig jaar was er een DJ [T7]. De tent [T1].', refs);
    expect(text).toBe('Vorig jaar was er een DJ. De tent [T1].');
    expect(sources.map((source) => source.ref)).toEqual(['T1']);
  });

  it('keeps the known refs of a marker with several, and lists each record once', () => {
    const refs = new RefRegistry();
    refs.add(tent);
    refs.add(beer);
    const { text, sources } = resolveMarkers('Kijk naar [T1, X9, B1] en nog eens [T1].', refs);
    expect(text).toBe('Kijk naar [T1, B1] en nog eens [T1].');
    expect(sources.map((source) => source.ref)).toEqual(['T1', 'B1']);
  });

  it('leaves text without markers alone', () => {
    const { text, sources } = resolveMarkers('Dat staat niet in de gegevens.', new RefRegistry());
    expect(text).toBe('Dat staat niet in de gegevens.');
    expect(sources).toEqual([]);
  });
});

describe('stripMarkers', () => {
  it('removes markers from an earlier answer, whose refs meant something else then', () => {
    expect(stripMarkers('Het bier kostte €480 [B1]. De tent [T1, T2].')).toBe(
      'Het bier kostte €480. De tent.',
    );
  });
});
