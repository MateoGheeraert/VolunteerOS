'use client';

import { useEffect, useState } from 'react';

/** The last answer per event for this page load: the tab shouldn't blink on every section change. */
const known = new Map<string, boolean>();

/**
 * Whether Mila shows on an event (`milaShows`), for the sidebar, which only knows the event from
 * the path. False until the first answer is in, and outside an event. Asked again whenever
 * `pathname` changes (an event may have been archived meanwhile), showing the last answer until
 * then; a failed request keeps that answer. The caller passes the path it already read: reading
 * it here would need a Suspense boundary around every caller.
 */
export function useMilaShows(eventId: string | null, pathname: string | null): boolean {
  const [answers, setAnswers] = useState<ReadonlyMap<string, boolean>>(known);

  useEffect(() => {
    if (!eventId) return;
    const controller = new AbortController();
    fetch(`/api/events/${eventId}/ai/shows`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ shows: boolean }>) : null))
      .then((body) => {
        if (!body) return;
        known.set(eventId, body.shows);
        setAnswers(new Map(known));
      })
      .catch(() => {
        // Aborted, or offline: the last answer stays.
      });
    return () => controller.abort();
  }, [eventId, pathname]);

  return eventId ? (answers.get(eventId) ?? false) : false;
}
