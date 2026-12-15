import { describe, expect, it } from 'vitest';
import type { Citation } from '../ai.types.js';
import { cleanRefs, resolveCites } from './cites.js';
import { labelIdsByName, labelIdsFor } from './event-labels.js';
import { requestPrompt } from './request-prompt.js';
import { toDroppedItems } from '../ai.types.js';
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

describe('requestPrompt', () => {
  const prompt = requestPrompt('feature@1', 'BASE', ' REQUEST', ' ONLY');

  it('adds the request rules only with a request, and says which variant ran', () => {
    expect(prompt(false)).toEqual({ promptVersion: 'feature@1', system: 'BASE' });
    expect(prompt(false, true)).toEqual({ promptVersion: 'feature@1', system: 'BASE' });
    expect(prompt(true)).toEqual({ promptVersion: 'feature@1+request', system: 'BASE REQUEST' });
    expect(prompt(true, true)).toEqual({
      promptVersion: 'feature@1+only',
      system: 'BASE REQUEST ONLY',
    });
  });

  it('falls back to the request rules for a feature without "only" rules', () => {
    expect(requestPrompt('f@1', 'B', ' R')(true, true)).toEqual({
      promptVersion: 'f@1+request',
      system: 'B R',
    });
  });
});

describe('event labels', () => {
  it('finds the labels she named, however they were written, once each', () => {
    const byName = labelIdsByName([
      { id: 'l-bar', name: ' Bar ' },
      { id: 'l-huur', name: 'Huur' },
    ]);
    expect(labelIdsFor(['bar', 'HUUR ', 'Bar', 'Verzonnen'], byName)).toEqual(['l-bar', 'l-huur']);
  });
});

describe('what a run left out', () => {
  it('keeps the first 30, with short titles and reasons', () => {
    const items = Array.from({ length: 35 }, (_, i) => ({
      title: ` Lijn ${i} ${'x'.repeat(300)}`,
      reason: 'exists',
    }));
    const kept = toDroppedItems(items);
    expect(kept).toHaveLength(30);
    expect(kept[0]!.title.startsWith('Lijn 0')).toBe(true);
    expect(kept[0]!.title.length).toBe(200);
  });
});
