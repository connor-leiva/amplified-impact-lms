// Cohort > Texts. An Owner or an Admin schedules a reminder text for a session. The message is editable.
// The SMS loop sends it when the time comes. Nothing here sends a text itself.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import {
  canScheduleSmsReminder,
  fifteenReminderBody,
  fifteenSendAt,
  morningReminderBody,
  morningSendAt,
  reminderCentralInputs,
  reminderCountLine,
  reminderScheduleError,
  reminderSendAt,
  reminderSignOff,
  reminderWhen,
} from '@ai/core';
import type { ReminderCounts } from '@ai/core';
import { useToaster } from '../../../components/primitives/Toaster';
import { Button } from '../../../components/r2/Button';
import { JoinLink, useJoinClickCounts } from '../join/JoinLink';
import { Confirm } from '../../../components/r2/Modal';
import { Page } from '../../../components/r2/Page';
import { Status } from '../../../components/r2/Status';
import type { StatusTone } from '../../../components/r2/Status';
import { PageHead, Sel, TextArea, k } from '../../../components/r2/kit';
import { useDb, useViewer } from '../../../data/hooks';
import { clock } from '../../../lib/clock';
import s from './Texts.module.css';

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

type ReminderStatus = 'scheduled' | 'cancelled' | 'queued' | 'missed';

interface ReminderRow {
  id: string;
  cohortId: string;
  sessionId: string;
  sessionTitle: string;
  body: string;
  sendAt: number;
  status: ReminderStatus;
  createdAt: number;
  cancelledAt: number | null;
  counts: ReminderCounts;
}

const EMPTY_COUNTS: ReminderCounts = { waiting: 0, sent: 0, skipped: 0, notSent: 0 };

const STATUS_LABEL: Record<ReminderStatus, string> = { scheduled: 'Scheduled', queued: 'Queued', cancelled: 'Cancelled', missed: 'Missed' };
const STATUS_TONE: Record<ReminderStatus, StatusTone> = { scheduled: 'warn', queued: 'ok', cancelled: 'off', missed: 'bad' };

let fixtureRows: ReminderRow[] = [];

async function request(path: string, method: string, body?: unknown): Promise<ReminderRow> {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(json.error || 'Something went wrong. Try again.');
  return json as ReminderRow;
}

export function Component() {
  const { cohortId = '' } = useParams();
  const db = useDb();
  const viewer = useViewer();
  const staff = db.staff.find((x) => viewer.actor.kind === 'staff' && x.id === viewer.actor.staffId);
  const allowed = canScheduleSmsReminder(staff?.role);
  const { toast } = useToaster();
  const clickCounts = useJoinClickCounts(cohortId, allowed);
  const signOff = reminderSignOff(staff?.name ?? '');
  const sessions = useMemo(
    () => db.sessions.filter((x) => x.cohortId === cohortId).slice().sort((a, b) => a.start - b.start || a.title.localeCompare(b.title)),
    [db.sessions, cohortId],
  );
  const [rows, setRows] = useState<ReminderRow[] | null>(FIXTURE ? fixtureRows.filter((r) => r.cohortId === cohortId) : null);
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? '');
  useEffect(() => {
    setSessionId((current) => (sessions.some((x) => x.id === current) ? current : (sessions[0]?.id ?? '')));
  }, [sessions]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);

  const session = sessions.find((x) => x.id === sessionId) ?? null;
  const sendAt = date && time ? reminderSendAt(date, time) : Number.NaN;

  const load = useCallback(async () => {
    if (FIXTURE) {
      setRows(fixtureRows.filter((r) => r.cohortId === cohortId));
      return;
    }
    setLoadError('');
    try {
      const res = await fetch(`/api/admin/cohorts/${encodeURIComponent(cohortId)}/sms-reminders`);
      const json = (await res.json().catch(() => ({}))) as { error?: string; reminders?: ReminderRow[] };
      if (!res.ok) throw new Error(json.error || 'Could not load texts.');
      setRows(json.reminders ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load texts.');
    }
  }, [cohortId]);

  useEffect(() => {
    if (!FIXTURE) void load();
  }, [load]);

  const apply = (at: number, nextBody: string) => {
    const inputs = reminderCentralInputs(at);
    setDate(inputs.date);
    setTime(inputs.time);
    setBody(nextBody);
    setError('');
  };

  const schedule = async () => {
    if (!allowed || !session) return;
    const at = reminderSendAt(date, time);
    const problem = reminderScheduleError({ sessionId: session.id, body, sendAt: at }, clock.now());
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    const text = body.trim();
    try {
      if (FIXTURE) {
        const row: ReminderRow = {
          id: `sr_${Date.now()}`,
          cohortId,
          sessionId: session.id,
          sessionTitle: session.title,
          body: text,
          sendAt: at,
          status: 'scheduled',
          createdAt: clock.now(),
          cancelledAt: null,
          counts: EMPTY_COUNTS,
        };
        fixtureRows = [...fixtureRows, row].sort((a, b) => a.sendAt - b.sendAt || a.id.localeCompare(b.id));
        setRows(fixtureRows.filter((r) => r.cohortId === cohortId));
        setBody('');
        return;
      }
      await request(`/api/admin/cohorts/${encodeURIComponent(cohortId)}/sms-reminders`, 'POST', { sessionId: session.id, body: text, sendAt: at });
      setBody('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!cancelId || !allowed) return;
    setBusy(true);
    setError('');
    try {
      if (FIXTURE) {
        fixtureRows = fixtureRows.map((r) => (r.id === cancelId ? { ...r, status: 'cancelled', cancelledAt: clock.now() } : r));
        setRows(fixtureRows.filter((r) => r.cohortId === cohortId));
        setCancelId(null);
        return;
      }
      await request(`/api/admin/cohorts/${encodeURIComponent(cohortId)}/sms-reminders/${encodeURIComponent(cancelId)}/cancel`, 'POST', {});
      setCancelId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const cancelling = rows?.find((r) => r.id === cancelId) ?? null;

  return (
    <Page>
      <PageHead
        title="Texts"
        description="Schedule a reminder text for a session. It goes out once, at the time you set, to learners who opted in to session texts."
      />
      {!allowed ? <p className={s.meta}>Only an Owner or an Admin can schedule a text.</p> : null}
      {loadError ? (
        <p className={s.error} role="alert">
          {loadError}{' '}
          <Button type="button" kind="quiet" onClick={() => void load()}>
            Retry
          </Button>
        </p>
      ) : null}
      <div className={s.layout}>
        <ul className={s.list} aria-label="Scheduled texts">
          {(rows ?? []).map((row) => (
            <li key={row.id} className={s.row}>
              <b>{row.sessionTitle}</b>
              <span className={s.meta}>
                <Status tone={STATUS_TONE[row.status]}>{STATUS_LABEL[row.status]}</Status>
              </span>
              <p className={s.meta}>{reminderWhen(row.sendAt)}</p>
              <p className={s.body}>{row.body}</p>
              {row.status === 'queued' ? <p className={s.meta}>{reminderCountLine(row.counts)}</p> : null}
              {row.status === 'scheduled' && allowed ? (
                <div className={s.actions}>
                  <Button type="button" kind="quiet" onClick={() => setCancelId(row.id)}>
                    Cancel Text
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
          {rows && rows.length === 0 ? <li className={s.meta}>No texts scheduled yet.</li> : null}
        </ul>
        <form
          className={s.form}
          onSubmit={(e) => {
            e.preventDefault();
            void schedule();
          }}
        >
          <label className={s.field}>
            <span>Session</span>
            <Sel aria-label="Session" value={sessionId} disabled={!allowed || sessions.length === 0} onChange={(e) => setSessionId(e.target.value)}>
              {sessions.length === 0 ? <option value="">No sessions</option> : null}
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </Sel>
          </label>
          {session ? <p className={s.meta}>Starts {reminderWhen(session.start)}.</p> : <p className={s.meta}>This cohort has no sessions yet.</p>}
          {session ? (
            <JoinLink
              sessionId={session.id}
              counts={allowed && clickCounts ? (clickCounts.get(session.id) ?? { total: 0, learners: 0 }) : undefined}
              onCopy={() => toast('Join link copied')}
            />
          ) : null}
          <div className={s.actions}>
            <Button
              type="button"
              disabled={!allowed || !session}
              onClick={() => session && apply(morningSendAt(session.start), morningReminderBody(session.title, session.start, session.id))}
            >
              Use Morning Text
            </Button>
            <Button
              type="button"
              disabled={!allowed || !session || signOff === ''}
              onClick={() => session && apply(fifteenSendAt(session.start), fifteenReminderBody(signOff, session.id))}
            >
              Use 15-Minute Text
            </Button>
          </div>
          <p className={s.meta}>Morning text is 3 hours before the session. The 15-minute text is 15 minutes before, and it signs off with your first name. You can change the time and the message.</p>
          <label className={s.field}>
            <span>Date (Central)</span>
            <input className={k.in} type="date" value={date} disabled={!allowed} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className={s.field}>
            <span>Time (Central)</span>
            <input className={k.in} type="time" value={time} disabled={!allowed} onChange={(e) => setTime(e.target.value)} />
          </label>
          {Number.isFinite(sendAt) ? <p className={s.meta}>Sends {reminderWhen(sendAt)}.</p> : null}
          <label className={s.field}>
            <span>Message</span>
            <TextArea rows={6} aria-label="Message" value={body} disabled={!allowed} onChange={(e) => setBody(e.target.value)} />
          </label>
          <p className={s.meta}>This is the text learners receive. You can edit it. {body.trim().length} / 1000</p>
          {error ? (
            <p className={s.error} role="alert">
              {error}
            </p>
          ) : null}
          <div className={s.actions}>
            <Button type="submit" kind="primary" disabled={!allowed || busy || !session}>
              Schedule Text
            </Button>
          </div>
          <p className={s.meta}>A learner who opted in to session texts gets it once. A number that replied STOP is skipped. Cancelling is possible until the time comes.</p>
        </form>
      </div>
      {cancelling ? (
        <Confirm
          title="Cancel This Text"
          body={`"${cancelling.sessionTitle}" will not be sent.`}
          cta="Cancel Text"
          danger
          keepOpen
          busy={busy}
          error={error || null}
          onClose={() => setCancelId(null)}
          onConfirm={() => void cancel()}
        />
      ) : null}
    </Page>
  );
}

export default Component;
