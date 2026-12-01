'use client';

import { useTransition } from 'react';

/**
 * Busy while a decision runs (return its promise). A failed call is reported by the action's own
 * feedback; thrown on from here, it would reach the page's error boundary.
 */
export function useBusy(): [boolean, (decide: () => unknown) => void] {
  const [busy, start] = useTransition();
  const run = (decide: () => unknown) =>
    start(async () => {
      try {
        await decide();
      } catch {}
    });
  return [busy, run];
}
