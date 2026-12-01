// The Zoom join URL for each course session. `GET /api/course` never sends it. This read is the
// calendar's: location and the description of a Google, Outlook or .ics invite. Fixture mode has no
// API, and a failed read leaves the URLs blank rather than inventing one.

import { useEffect, useState } from 'react';
import { isFixture } from '../../data/boot';
import type { CourseSession } from '../course/Course.vm';

export function withSessionZooms(sessions: readonly CourseSession[], zooms: Readonly<Record<string, string>>): CourseSession[] {
  if (!Object.keys(zooms).length) return sessions as CourseSession[];
  let changed = false;
  const next = sessions.map((s) => {
    const zoom = zooms[s.id];
    if (!zoom || s.zoom === zoom) return s;
    changed = true;
    return { ...s, zoom };
  });
  return changed ? next : (sessions as CourseSession[]);
}

/** `{ id: zoom }` for the signed-in learner's cohort. Empty in fixture mode and when the read fails. */
export function useSessionZooms(): Record<string, string> {
  const [zooms, setZooms] = useState<Record<string, string>>({});
  useEffect(() => {
    if (isFixture) return undefined;
    let stop = false;
    fetch('/api/sessions/calendar', { credentials: 'include', headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { sessions?: { id?: string; zoom?: string }[] } | null) => {
        if (stop || !body?.sessions) return;
        const next: Record<string, string> = {};
        for (const s of body.sessions) if (s.id && s.zoom) next[s.id] = s.zoom;
        setZooms(next);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, []);
  return zooms;
}
