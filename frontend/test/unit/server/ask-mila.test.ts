import { describe, expect, it } from 'vitest';
import { toActionError } from '@/server/action-client';
import { ApiError } from '@/server/api-errors';
import { asksMila } from '@/server/ai/ask-mila';

const refused = (message: string) =>
  toActionError(
    new ApiError(409, { statusCode: 409, message }, 'POST /api/events/1/ai/task-suggestions'),
    { name: 'ask', ...asksMila },
  ).message;

describe('a request Mila refuses', () => {
  it.each([
    ['run_busy: Mila is already working on another request', 'mila.common.refused.run_busy'],
    ['unavailable: AI is not available', 'mila.common.refused.unavailable'],
    ['cap_reached: The monthly AI budget is used up', 'mila.common.failure.cap_reached'],
    ['promotion: audience', 'mila.promotion.blockedError'],
    ['promotion: disabled', 'mila.promotion.disabledError'],
    ['An archived event cannot be changed', 'events.readOnly'],
    ['Something else changed', 'common.conflict'],
  ])('says why: %s', (message, key) => {
    expect(refused(message)).toBe(key);
  });
});
