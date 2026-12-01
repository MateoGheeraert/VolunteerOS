import { describe, expect, it } from 'vitest';
import type { Citation } from '../ai.types.js';
import { cleanRefs, resolveCites } from './cites.js';
import { formatEuro, normalizeText, shortEuro } from './text.js';

describe('normalizeText', () => {
  it('ignores case and spacing, and nothing else', () => {
    expect(normalizeText('  Tent   Huren\n')).toBe('tent huren');
    expect(normalizeText('Café')).not.toBe(normalizeText('Cafe'));
  });
});

describe('euro amounts', () => {
  it('writes them as organizers do, or in the short prompt form', () => {
    expect(formatEuro(78_230)).toBe('€ 782,30');
    expect(formatEuro(-42_000)).toBe('€ -420,00');
    expect(shortEuro(8000)).toBe('€80');
    expect(shortEuro(16_580)).toBe('€165.80');
  });
});

describe('cites', () => {
  const refs = new Map<string, Citation>([
    ['E', { type: 'event', id: 'event-1', label: 'Kerstmarkt' }],
    ['P1', { type: 'task', id: 'task-1', label: 'Tent huren' }],
  ]);

  it('resolves each record once, with or without the prompt’s brackets', () => {
    expect(resolveCites(['P1', '[P1]', ' E '], refs)?.map((c) => c.id)).toEqual([
      'task-1',
      'event-1',
    ]);
    expect(cleanRefs(['[P1]', 'P1'])).toEqual(['P1']);
  });

  it('backs nothing when a reference is unknown or missing', () => {
    expect(resolveCites([], refs)).toBeNull();
    expect(resolveCites(['P1', 'P9'], refs)).toBeNull();
    expect(resolveCites([''], refs)).toBeNull();
  });
});
