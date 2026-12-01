import type { PromotionState } from '@/api/generated/types.gen';

interface BarState {
  guard: PromotionState['guard']['state'];
  thinking: boolean;
  pending: number;
  hasPlan: boolean;
}

/** What her line on the Promotie tab says. */
export function promotionBarMessage({ guard, thinking, pending, hasPlan }: BarState) {
  if (guard === 'disabled') return 'disabled';
  if (thinking) return 'thinking';
  if (guard === 'blocked') return 'blocked';
  if (pending > 0) return 'suggestions';
  return hasPlan ? 'planned' : 'idle';
}

/** The smaller line below it; none once no plan can be made any more. */
export function promotionBarDetail({ guard, pending }: Pick<BarState, 'guard' | 'pending'>) {
  if (guard === 'blocked') return 'blockedDetail';
  if (pending > 0) return 'suggestionsDetail';
  return guard === 'ready' ? 'detail' : null;
}
