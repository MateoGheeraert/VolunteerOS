import { describe, expect, it } from 'vitest';
import { runAll } from '@/features/ai/run-all';

describe('"Alles toevoegen" over more than one request', () => {
  it('runs them one after the other', async () => {
    const order: string[] = [];
    await runAll([
      async () => {
        await Promise.resolve();
        order.push('teams');
      },
      async () => void order.push('changes'),
    ]);
    expect(order).toEqual(['teams', 'changes']);
  });

  it('still runs the next when one is thrown on, and throws that on at the end', async () => {
    const order: string[] = [];
    const all = runAll([
      async () => {
        throw new Error('offline');
      },
      async () => void order.push('changes'),
    ]);
    await expect(all).rejects.toThrow('offline');
    expect(order).toEqual(['changes']);
  });
});
