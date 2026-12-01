/**
 * "Alles toevoegen" that takes more than one request: one after the other. One that fails doesn't
 * keep the next from running (what it would have added stays proposed, and its action says why); a
 * thrown error is thrown on at the end.
 */
export async function runAll(steps: (() => Promise<unknown>)[]): Promise<void> {
  let thrown: { error: unknown } | null = null;
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      thrown ??= { error };
    }
  }
  if (thrown) throw thrown.error;
}
