// D-293: Cohort > Notifications. Staff with `announce` save a draft, preview it, and publish it.
// Publish is its own action. A draft is not shown to learners. Nothing here sends email or text.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MOBILE_NUMBER_NOTICE, adminStamp, can, noticeDraft, noticeReach } from '@ai/core';
import type { NoticeRecord } from '@ai/core';
import { Button } from '../../../components/r2/Button';
import { Confirm } from '../../../components/r2/Modal';
import { Modal } from '../../../components/r2/Modal';
import { Page } from '../../../components/r2/Page';
import { Status } from '../../../components/r2/Status';
import { PageHead, Sel, TextArea, k } from '../../../components/r2/kit';
import { useDb, useViewer } from '../../../data/hooks';
import { draftInput, emptyForm, formMatches, formOf } from './notices.vm';
import type { NoticeForm } from './notices.vm';
import s from './Notifications.module.css';

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

interface AdminNotice extends NoticeRecord {
  reach: number;
}

let fixtureRows: AdminNotice[] | null = null;

function fixtureList(people: { status: string; cohortId: string; test?: true }[]): AdminNotice[] {
  fixtureRows ??= [{ ...MOBILE_NUMBER_NOTICE, reach: noticeReach(people, 'all', null) }];
  return fixtureRows;
}

async function request(path: string, method: string, body?: unknown): Promise<AdminNotice> {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined && method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(json.error || 'Something went wrong. Try again.');
  return json as AdminNotice;
}

export function Component() {
  const db = useDb();
  const viewer = useViewer();
  const allowed = viewer.actor.kind === 'staff' && can(db, viewer.actor, 'announce');
  const sender = db.staff.find((x) => viewer.actor.kind === 'staff' && x.id === viewer.actor.staffId)?.name ?? '';
  const people = useMemo(() => db.users.map((u) => ({ status: u.status, cohortId: u.cohortId, test: u.test })), [db.users]);
  const cohorts = useMemo(() => db.cohorts.slice().sort((a, b) => a.name.localeCompare(b.name)), [db.cohorts]);
  const [rows, setRows] = useState<AdminNotice[] | null>(FIXTURE ? fixtureList(people) : null);
  const [form, setForm] = useState<NoticeForm>(() => (FIXTURE ? formOf(MOBILE_NUMBER_NOTICE) : emptyForm(sender)));
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (FIXTURE) {
      setRows(fixtureList(people));
      return;
    }
    setLoadError('');
    try {
      const res = await fetch('/api/admin/notices');
      const json = (await res.json().catch(() => ({}))) as { error?: string; notices?: AdminNotice[] };
      if (!res.ok) throw new Error(json.error || 'Could not load announcements.');
      setRows(json.notices ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load announcements.');
    }
  }, [people]);

  useEffect(() => {
    if (!FIXTURE) void load();
  }, [load]);

  const selected = rows?.find((r) => r.id === form.id) ?? null;
  const set = (patch: Partial<NoticeForm>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    if (!allowed) return;
    const check = noticeDraft(draftInput(form));
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError('');
    setBusy(true);
    try {
      if (FIXTURE) {
        const now = Date.now();
        const reach = noticeReach(people, check.value.audience, check.value.cohortId);
        const next: AdminNotice = selected
          ? { ...selected, ...check.value, updatedAt: now, reach }
          : { id: `n_${now}`, ...check.value, status: 'draft', createdAt: now, updatedAt: now, publishedAt: null, createdBy: null, reach };
        fixtureRows = selected ? fixtureList(people).map((r) => (r.id === next.id ? next : r)) : [next, ...fixtureList(people)];
        setRows(fixtureRows);
        setForm(formOf(next));
        return;
      }
      const saved = selected
        ? await request(`/api/admin/notices/${encodeURIComponent(selected.id)}`, 'PUT', check.value)
        : await request('/api/admin/notices', 'POST', check.value);
      setForm(formOf(saved));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    if (!selected || !allowed) return;
    setBusy(true);
    setError('');
    try {
      if (FIXTURE) {
        const now = Date.now();
        const next: AdminNotice = { ...selected, status: 'published', publishedAt: now, updatedAt: now };
        fixtureRows = fixtureList(people).map((r) => (r.id === next.id ? next : r));
        setRows(fixtureRows);
        setForm(formOf(next));
        setConfirm(false);
        return;
      }
      await request(`/api/admin/notices/${encodeURIComponent(selected.id)}/publish`, 'POST');
      setConfirm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const check = noticeDraft(draftInput(form));
  const dirty = selected ? !formMatches(form, selected) : true;
  const canPublish = allowed && !!selected && selected.status === 'draft' && !dirty && check.ok;
  const locked = selected?.status === 'published';

  return (
    <Page>
      <PageHead
        title="Notifications"
        description="In-app announcements learners see in the portal. A draft stays here until you publish it. Publishing does not send an email or a text."
        right={
          allowed ? (
            <Button
              onClick={() => {
                setForm(emptyForm(sender));
                setError('');
              }}
            >
              New Announcement
            </Button>
          ) : (
            <Status tone="off">Read only</Status>
          )
        }
      />
      {loadError ? (
        <p className={s.error} role="alert">
          {loadError}{' '}
          <Button type="button" kind="quiet" onClick={() => void load()}>
            Retry
          </Button>
        </p>
      ) : null}
      <div className={s.layout}>
        <ul className={s.list} aria-label="Announcements">
          {(rows ?? []).map((row) => (
            <li key={row.id}>
              <button type="button" className={s.row} aria-current={row.id === form.id ? 'true' : undefined} onClick={() => { setForm(formOf(row)); setError(''); }}>
                <b>{row.title}</b>
                <span className={`${s.meta} ${s.tags}`}>
                  <Status tone={row.status === 'published' ? 'ok' : 'off'}>{row.status === 'published' ? 'Published' : 'Draft'}</Status>
                  <span>{row.audience === 'all' ? 'All Learners' : (cohorts.find((c) => c.id === row.cohortId)?.name ?? 'One Cohort')}</span>
                </span>
                <span className={s.meta}>{row.status === 'published' && row.publishedAt ? `Published ${adminStamp(row.publishedAt)}` : `Saved ${adminStamp(row.updatedAt)}`}</span>
              </button>
            </li>
          ))}
          {rows && rows.length === 0 ? <li className={s.meta}>No announcements yet.</li> : null}
        </ul>
        <form
          className={s.form}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className={s.field}>
            <span>Title</span>
            <input className={k.in} value={form.title} disabled={locked || !allowed} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className={s.field}>
            <span>Message</span>
            <TextArea rows={5} value={form.body} disabled={locked || !allowed} onChange={(e) => set({ body: e.target.value })} />
          </label>
          <label className={s.field}>
            <span>Sender</span>
            <input className={k.in} value={form.senderName} disabled={locked || !allowed} onChange={(e) => set({ senderName: e.target.value })} />
          </label>
          <label className={s.field}>
            <span>Audience</span>
            <Sel
              aria-label="Audience"
              value={form.audience === 'cohort' ? form.cohortId || 'cohort' : 'all'}
              disabled={locked || !allowed}
              onChange={(e) => {
                const value = e.target.value;
                if (value === 'all') set({ audience: 'all', cohortId: '' });
                else set({ audience: 'cohort', cohortId: value === 'cohort' ? (cohorts[0]?.id ?? '') : value });
              }}
            >
              <option value="all">All Learners</option>
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Sel>
          </label>
          <label className={s.field}>
            <span>Button Label</span>
            <input className={k.in} value={form.ctaLabel} disabled={locked || !allowed} onChange={(e) => set({ ctaLabel: e.target.value })} />
          </label>
          <label className={s.field}>
            <span>Link</span>
            <input className={k.in} value={form.ctaHref} disabled={locked || !allowed} placeholder="/learn/account" onChange={(e) => set({ ctaHref: e.target.value })} />
          </label>
          {selected ? <p className={s.meta}>Reaches {selected.reach} learners. The count leaves out test accounts.</p> : null}
          {error ? (
            <p className={s.error} role="alert">
              {error}
            </p>
          ) : null}
          {locked ? <p className={s.meta}>A published announcement stays as it was sent.</p> : null}
          <div className={s.actions}>
            <Button type="submit" kind="primary" disabled={!allowed || locked || busy}>
              Save Draft
            </Button>
            <Button
              type="button"
              disabled={!check.ok}
              onClick={() => setPreview(true)}
            >
              Preview
            </Button>
            <Button type="button" kind="primary" disabled={!canPublish || busy} onClick={() => setConfirm(true)}>
              Publish
            </Button>
          </div>
          {selected && dirty && selected.status === 'draft' ? <p className={s.meta}>Save the draft before you publish it.</p> : null}
          <p className={s.meta}>All Learners reaches every cohort. A cohort name reaches only that cohort.</p>
        </form>
      </div>
      {preview && check.ok ? (
        <Modal title="Preview" onClose={() => setPreview(false)} focusClose>
          <div className={s.preview}>
            <b>{check.value.title}</b>
            <p>{check.value.body}</p>
            <p className={s.meta}>{check.value.senderName}</p>
            {check.value.ctaLabel ? <p>{check.value.ctaLabel}</p> : null}
            {check.value.ctaHref ? <p className={s.meta}>Opens {check.value.ctaHref}</p> : null}
            <p className={s.meta}>{selected?.status === 'published' ? 'Learners can already see this.' : 'Learners do not see this until you publish it.'}</p>
          </div>
        </Modal>
      ) : null}
      {confirm && selected ? (
        <Confirm
          title="Publish Announcement"
          body={`Learners will see "${selected.title}" in the app. This reaches ${selected.reach} learners.`}
          warn="Nothing is emailed or texted."
          cta="Publish"
          keepOpen
          busy={busy}
          error={error || null}
          onClose={() => setConfirm(false)}
          onConfirm={() => void publish()}
        />
      ) : null}
    </Page>
  );
}

export default Component;
