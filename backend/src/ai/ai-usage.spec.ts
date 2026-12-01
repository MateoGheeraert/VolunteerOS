import { describe, expect, it } from 'vitest';
import { isWithinCap } from './ai-usage.service.js';

describe('isWithinCap', () => {
  it('lets on-demand runs use the whole cap', () => {
    expect(isWithinCap(999_999, 1000, 'on_demand')).toBe(true);
    expect(isWithinCap(1_000_000, 1000, 'on_demand')).toBe(false);
  });

  it('stops triggered runs at 80% of the cap', () => {
    expect(isWithinCap(799_999, 1000, 'event_created')).toBe(true);
    expect(isWithinCap(800_000, 1000, 'event_created')).toBe(false);
    expect(isWithinCap(800_000, 1000, 'question_answered')).toBe(false);
  });

  it('allows nothing with a zero cap', () => {
    expect(isWithinCap(0, 0, 'on_demand')).toBe(false);
  });
});
