// /j/:code inside the learner shell. The server sends a signed-out visitor to sign in and back, and it
// is the only thing that redirects to Zoom, and only for someone on the cohort roster or an Owner
// or Admin. This page never prints a Zoom URL.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { canScheduleSmsReminder, dueTimeMtCt, isJoinCode, joinLinkDecision, joinOpensIn, rosterLearners, sessionJoinCode } from '@ai/core';
import type { Db } from '@ai/core';
import { useDb, useNow, useViewer } from '../../data/hooks';
import { signInFor } from '../../data/http';
import type { Viewer } from '../../data/repository';
import s from './JoinPage.module.css';

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

type View =
  | { state: 'loading' }
  | { state: 'wait'; title: string; start: number; opensAt: number }
  | { state: 'denied'; title: string }
  | { state: 'missing' }
  | { state: 'go' };

function fixtureAllowed(db: Db, viewer: Viewer, cohortId: string): boolean {
  const actor = viewer.actor;
  if (actor.kind === 'staff') {
    const staff = db.staff.find((x) => x.id === actor.staffId);
    return canScheduleSmsReminder(staff?.role);
  }
  return rosterLearners(db, cohortId).some((u) => u.id === actor.userId);
}

function fixtureView(db: Db, viewer: Viewer, code: string, now: number): View {
  if (!isJoinCode(code)) return { state: 'missing' };
  const session = db.sessions.find((x) => sessionJoinCode(x.id) === code);
  if (!session) return { state: 'missing' };
  if (!fixtureAllowed(db, viewer, session.cohortId)) return { state: 'denied', title: session.title };
  const decision = joinLinkDecision(session, now);
  if (decision.kind === 'wait') return { state: 'wait', title: session.title, start: session.start, opensAt: decision.opensAt };
  return { state: 'go' };
}

/**
 * Where the holding page goes once Join is open: back to this link with `?c=1`, so the server can
 * redirect to Zoom. The fixture preview cannot, so it stays on the page. Denied and missing never leave.
 */
export function joinOpenHref(code: string, view: View, now: number, fixture = FIXTURE): string | null {
  if (fixture) return null;
  if (view.state === 'go' || (view.state === 'wait' && now >= view.opensAt)) return `/j/${code}?c=1`;
  return null;
}

export function Component() {
  const { code = '' } = useParams();
  const normalized = code.toLowerCase();
  const db = useDb();
  const viewer = useViewer();
  const now = useNow(1000);
  const [remote, setRemote] = useState<View | null>(FIXTURE ? null : { state: 'loading' });

  useEffect(() => {
    if (FIXTURE) return undefined;
    let cancel = false;
    void (async () => {
      try {
        const res = await fetch(`/api/join-link/${encodeURIComponent(normalized)}`);
        if (cancel) return;
        if (res.status === 401) {
          window.location.replace(signInFor(`/j/${normalized}`));
          return;
        }
        if (!res.ok) {
          setRemote({ state: 'missing' });
          return;
        }
        const body = (await res.json()) as View;
        if (!cancel) setRemote(body.state === 'wait' || body.state === 'denied' || body.state === 'missing' || body.state === 'go' ? body : { state: 'missing' });
      } catch {
        if (!cancel) setRemote({ state: 'missing' });
      }
    })();
    return () => {
      cancel = true;
    };
  }, [normalized]);

  const view: View = FIXTURE ? fixtureView(db, viewer, normalized, now) : (remote ?? { state: 'loading' });

  useEffect(() => {
    const href = joinOpenHref(normalized, view, now);
    if (href) window.location.replace(href);
  }, [view, now, normalized]);

  return (
    <div className={s.page}>
      {view.state === 'loading' ? (
        <p className={s.sub} role="status">
          One moment.
        </p>
      ) : null}
      {view.state === 'missing' ? (
        <>
          <h1 className={s.h1}>Join Link Not Found</h1>
          <p className={s.sub}>That link does not match a session.</p>
          <Link className={s.cta} to="/sessions">
            Open Sessions
          </Link>
        </>
      ) : null}
      {view.state === 'denied' ? (
        <>
          <h1 className={s.h1}>For Cohort Learners</h1>
          <p className={s.title}>{view.title}</p>
          <p className={s.sub}>This session is for learners in its cohort.</p>
          <Link className={s.cta} to="/sessions">
            Open Sessions
          </Link>
        </>
      ) : null}
      {view.state === 'wait' ? (
        <>
          <h1 className={s.h1}>Join Opens Soon</h1>
          <p className={s.title}>{view.title}</p>
          <p className={s.when}>Starts {dueTimeMtCt(view.start)}.</p>
          <p className={s.count} aria-live="polite">
            Join opens in {joinOpensIn(Math.max(0, view.opensAt - now))}.
          </p>
          <p className={s.sub}>This page opens the meeting when Join opens, 15 minutes before the start.</p>
          <Link className={s.cta} to="/sessions">
            Open Sessions
          </Link>
        </>
      ) : null}
      {view.state === 'go' ? (
        <>
          <h1 className={s.h1}>Join Is Open</h1>
          <p className={s.sub}>Opening the meeting.</p>
        </>
      ) : null}
    </div>
  );
}

export default Component;
