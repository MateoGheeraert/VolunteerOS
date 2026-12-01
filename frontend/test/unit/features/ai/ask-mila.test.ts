import { describe, expect, it } from 'vitest';
import { askMilaSchema, instructionBody } from '@/features/ai/schemas';

describe('asking Mila', () => {
  it('sends a trimmed instruction, or none at all', () => {
    expect(instructionBody(askMilaSchema.parse({ instruction: '  geen drukwerk ' }))).toEqual({
      instruction: 'geen drukwerk',
    });
    expect(
      instructionBody(askMilaSchema.parse({ instruction: '   ' })).instruction,
    ).toBeUndefined();
  });

  it('takes at most 500 characters', () => {
    expect(askMilaSchema.safeParse({ instruction: 'a'.repeat(500) }).success).toBe(true);
    expect(askMilaSchema.safeParse({ instruction: 'a'.repeat(501) }).success).toBe(false);
  });
});
