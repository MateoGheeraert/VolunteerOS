'use client';

import { useEffect, useState } from 'react';

/** Answers per event for this page load: the tab shouldn't blink on every section change. */
const known = new Map<string, boolean>();

/**
 * Whether Mila shows on an event (`milaShows`), for the sidebar, which only knows the event from
 * the path. False until the answer is in, and outside an event.
 */
export function useMilaShows(eventId: string | null): boolean {
  const [answers, setAnswers] = useState<ReadonlyMap<string, boolean>>(known);

  useEffect(() => {
    if (!eventId || known.has(eventId)) return;
    const controller = new AbortController();
    fetch(`/api/events/${eventId}/ai/shows`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ shows: boolean }>) : null))
      .then((body) => {
        known.set(eventId, body?.shows ?? false);
        setAnswers(new Map(known));
      })
      .catch(() => {
        // Aborted, or offline: no tab this time.
      });
    return () => controller.abort();
  }, [eventId]);

  return eventId ? (answers.get(eventId) ?? false) : false;
}
