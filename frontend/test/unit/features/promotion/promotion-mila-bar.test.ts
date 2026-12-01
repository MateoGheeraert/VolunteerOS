import { describe, expect, it } from 'vitest';
import { promotionBarDetail, promotionBarMessage } from '@/features/promotion/mila/bar';

const ready = { guard: 'ready', thinking: false, pending: 0, hasPlan: false } as const;

describe("Mila's line on the Promotie tab", () => {
  it('offers a plan, or says the plan stands', () => {
    expect(promotionBarMessage(ready)).toBe('idle');
    expect(promotionBarMessage({ ...ready, hasPlan: true })).toBe('planned');
    expect(promotionBarDetail(ready)).toBe('detail');
  });

  it('counts the actions still to decide on', () => {
    const pending = { ...ready, hasPlan: true, pending: 3 };
    expect(promotionBarMessage(pending)).toBe('suggestions');
    expect(promotionBarDetail(pending)).toBe('suggestionsDetail');
  });

  it('says when she works, needs the Publiek first, or no plan can be made any more', () => {
    expect(promotionBarMessage({ ...ready, thinking: true, pending: 3 })).toBe('thinking');
    expect(promotionBarMessage({ ...ready, guard: 'blocked', pending: 3 })).toBe('blocked');
    expect(promotionBarDetail({ ...ready, guard: 'blocked', pending: 3 })).toBe('blockedDetail');
    expect(promotionBarMessage({ ...ready, guard: 'disabled', thinking: true })).toBe('disabled');
    expect(promotionBarDetail({ ...ready, guard: 'disabled' })).toBeNull();
  });
});
