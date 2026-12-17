// The short join link for one session, with a copy button and, for an Owner or an Admin, the click count.
import { useCallback, useEffect, useState } from 'react';
import { joinClickLine, sessionJoinLink } from '@ai/core';
import { Button } from '../../../components/r2/Button';
import s from './JoinLink.module.css';

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

export interface JoinClickCount {
  total: number;
  learners: number;
}

export function useJoinClickCounts(cohortId: string, enabled: boolean): Map<string, JoinClickCount> | null {
  const [rows, setRows] = useState<Map<string, JoinClickCount> | null>(FIXTURE ? new Map() : null);
  useEffect(() => {
    if (!enabled || FIXTURE) return undefined;
    let cancel = false;
    void (async () => {
      try {
        const res = await fetch(`/api/admin/cohorts/${encodeURIComponent(cohortId)}/join-clicks`);
        if (!res.ok || cancel) return;
        const json = (await res.json()) as { counts?: { sessionId: string; total: number; learners: number }[] };
        if (cancel) return;
        setRows(new Map((json.counts ?? []).map((row) => [row.sessionId, { total: row.total, learners: row.learners }])));
      } catch {
        /* the link still copies if the count cannot load */
      }
    })();
    return () => {
      cancel = true;
    };
  }, [cohortId, enabled]);
  return enabled ? rows : null;
}

export function JoinLink({
  sessionId,
  counts,
  onCopy,
}: {
  sessionId: string;
  /** Null while the count is still loading. Undefined hides it. */
  counts?: JoinClickCount | null;
  onCopy: () => void;
}) {
  const link = sessionJoinLink(sessionId);
  const copy = useCallback(
    (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      try {
        void navigator.clipboard.writeText(link);
      } catch {
        /* no clipboard permission: the toast still confirms, as the schedule menu does */
      }
      onCopy();
    },
    [link, onCopy],
  );
  return (
    <div className={s.box}>
      <div className={s.field}>
        <span>Text Link</span>
        <p className={s.link}>{link}</p>
      </div>
      <Button type="button" onClick={copy}>
        Copy Link
      </Button>
      {counts ? (
        <p className={s.count}>
          <span>Join Clicks</span> {joinClickLine(counts.total, counts.learners)}
        </p>
      ) : null}
      <p className={s.note}>Put this in a reminder text. Each learner's text gets their own link, so a tap is tied to them.</p>
    </div>
  );
}
