import { describe, expect, it } from 'vitest';
import { milaShows } from '@/features/ai/mila-gate';

const shown = { aiEnabled: true, canManage: true, eventStatus: 'published' } as const;

describe('whether Mila shows on an event', () => {
  it('is for the people who manage an event that is not archived, while AI is on', () => {
    expect(milaShows(shown)).toBe(true);
    expect(milaShows({ ...shown, eventStatus: 'draft' })).toBe(true);
    expect(milaShows({ ...shown, eventStatus: 'completed' })).toBe(true);
  });

  it('hides her entirely on an archived event', () => {
    expect(milaShows({ ...shown, eventStatus: 'archived' })).toBe(false);
  });

  it('hides her from members and while AI is off', () => {
    expect(milaShows({ ...shown, canManage: false })).toBe(false);
    expect(milaShows({ ...shown, aiEnabled: false })).toBe(false);
  });
});
