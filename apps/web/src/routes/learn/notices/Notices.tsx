// D-293: the learner's notification bell, panel, and optional banner. Drafts never arrive here.
// D-294: the drawer redesign. A 420px panel under the bell on a desktop, a full-height sheet under 640px.
// Rows are grouped by day, open in place, are marked read when opened and can be marked unread again.
// Read state and the banner's dismissal are stored per learner. Fixture mode draws nothing unless
// `?review=notices` (one sample) or `?review=notices-list` (four), which is how a local review sees them.
// Http mode ignores that param.
// D-295: rows print short times, a replay notice draws the replay mark, and an opened live build reminder shows
// the build's date tile.
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { MOBILE_NUMBER_NOTICE, bannerNotice, unreadCount } from '@ai/core';
import type { LearnerNotice } from '@ai/core';
import { Icon } from '../../../components/Icon';
import { useViewportWidth } from '../../../shell/hooks';
import { CalMenu } from '../lms-v3/CalMenu';
import { bellBadge, bellLabel, noticeAvatar, noticeGroups, noticeKind, unreadChip } from './notices.vm';
import type { NextBuild, NoticeAvatar, NoticeEvent, NoticeRow, NoticeSession } from './notices.vm';
import './notices.css';

/** Fixture builds only. Read at render so a test can stub the env. Http mode never treats the review param as data. */
const fixtureMode = (): boolean => import.meta.env.VITE_DATA_SOURCE === 'fixture';

/** Under this width the drawer is a full-height sheet. */
const SHEET_BELOW = 640;
/** The panel's fade and the sheet's slide, in ms. notices.css holds the same two numbers. */
const PANEL_MS = 180;
const SHEET_MS = 260;

const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type NoticeAction = 'read' | 'unread' | 'dismiss';

interface NoticeContext {
  notices: LearnerNotice[];
  now: number;
  nextBuild: NextBuild | null;
  sessions: readonly NoticeSession[];
  open: boolean;
  setOpen: (open: boolean) => void;
  unread: number;
  banner: LearnerNotice | null;
  markRead: (id: string) => void;
  markUnread: (id: string) => void;
  markAllRead: () => void;
  dismissBanner: (id: string) => void;
}

const Ctx = createContext<NoticeContext | null>(null);

const HOUR = 3_600_000;

const SAMPLE: LearnerNotice = {
  id: 'notice_sample',
  title: MOBILE_NUMBER_NOTICE.title,
  body: MOBILE_NUMBER_NOTICE.body,
  senderName: MOBILE_NUMBER_NOTICE.senderName,
  ctaLabel: MOBILE_NUMBER_NOTICE.ctaLabel,
  ctaHref: MOBILE_NUMBER_NOTICE.ctaHref,
  publishedAt: MOBILE_NUMBER_NOTICE.createdAt,
  read: false,
  bannerDismissed: false,
};

/** The review list: four samples shaped like the approved design's (no course title: D-173), two unread today and two read earlier. Fixture mode only. */
const sampleList = (now: number): LearnerNotice[] => [
  { ...SAMPLE, publishedAt: now - 2 * HOUR },
  {
    id: 'notice_sample_live',
    title: 'This Week’s Live Build Is Wednesday',
    body: 'The next live build is Wednesday. Add it to your calendar so the hour stays protected, and bring last week’s work with you.',
    senderName: 'Amplified AI Accelerator',
    ctaLabel: 'Open Schedule',
    ctaHref: '/learn/schedule',
    publishedAt: now - 5 * HOUR,
    read: false,
    bannerDismissed: false,
  },
  {
    id: 'notice_sample_replay',
    title: 'Last Week’s Replay Is Up',
    body: 'Missed the live build, or want a second pass? The full replay is ready on the week’s page. Watch it before Wednesday.',
    senderName: 'Amplified AI Accelerator',
    ctaLabel: 'Watch Replay',
    ctaHref: '/learn/week/1?replay=sample',
    publishedAt: now - 30 * HOUR,
    read: true,
    bannerDismissed: false,
  },
  {
    id: 'notice_sample_welcome',
    title: 'Welcome to the Accelerator',
    body: 'Glad you are here. Start with Foundations, then join us live each Wednesday. Everything you build in this course is yours to keep and run with your team.',
    senderName: 'Connor Leiva',
    ctaLabel: null,
    ctaHref: null,
    publishedAt: now - 9 * 24 * HOUR,
    read: true,
    bannerDismissed: false,
  },
];

function isNotice(v: unknown): v is LearnerNotice {
  if (!v || typeof v !== 'object') return false;
  const n = v as LearnerNotice;
  return typeof n.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string' && typeof n.publishedAt === 'number';
}

async function postNotice(id: string, action: NoticeAction): Promise<boolean> {
  try {
    const res = await fetch(`/api/me/notices/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * `now` is the frame's clock (the fixture's frozen one); without it, the device's. `nextBuild` is the next live
 * build the shell already has, for the empty state; a shell with no sessions passes nothing. `sessions` are the
 * shell's sessions, which a live build reminder's date tile is read from (D-295).
 */
const NO_SESSIONS: readonly NoticeSession[] = [];

export function Notices({
  children,
  now,
  nextBuild = null,
  sessions = NO_SESSIONS,
}: {
  children: ReactNode;
  now?: number;
  nextBuild?: NextBuild | null;
  sessions?: readonly NoticeSession[];
}) {
  const location = useLocation();
  const review = fixtureMode() ? new URLSearchParams(location.search).get('review') : null;
  const [notices, setNotices] = useState<LearnerNotice[]>([]);
  const [open, setOpen] = useState(false);
  const [mountedAt] = useState(() => Date.now());
  const clock = now ?? mountedAt;

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (fixtureMode()) {
      setNotices(review === 'notices' ? [{ ...SAMPLE }] : review === 'notices-list' ? sampleList(now ?? Date.now()) : []);
      return;
    }
    let alive = true;
    fetch('/api/me/notices')
      .then((res) => (res.ok ? res.json() : { notices: [] }))
      .then((body: { notices?: unknown }) => {
        if (!alive) return;
        setNotices(Array.isArray(body.notices) ? body.notices.filter(isNotice) : []);
      })
      .catch(() => {
        if (alive) setNotices([]);
      });
    return () => {
      alive = false;
    };
    // The samples are stamped once, from the clock the review opened on.
  }, [review]);

  /** One learner's change to one row: drawn at once, sent, and put back if the API refuses it. */
  const change = useCallback((id: string, action: NoticeAction, patch: Partial<LearnerNotice>) => {
    let before: LearnerNotice | undefined;
    setNotices((list) =>
      list.map((n) => {
        if (n.id !== id) return n;
        before = n;
        return { ...n, ...patch };
      }),
    );
    if (fixtureMode()) return;
    void postNotice(id, action).then((ok) => {
      if (ok || !before) return;
      const prev = before;
      setNotices((list) => list.map((n) => (n.id === id ? { ...n, read: prev.read, bannerDismissed: prev.bannerDismissed } : n)));
    });
  }, []);

  const markRead = useCallback((id: string) => change(id, 'read', { read: true }), [change]);
  const markUnread = useCallback((id: string) => change(id, 'unread', { read: false }), [change]);
  const dismissBanner = useCallback((id: string) => change(id, 'dismiss', { bannerDismissed: true }), [change]);
  const unreadIds = notices.filter((n) => !n.read).map((n) => n.id);
  const markAllRead = () => unreadIds.forEach((id) => markRead(id));

  const value: NoticeContext = {
    notices,
    now: clock,
    nextBuild,
    sessions,
    open,
    setOpen,
    unread: unreadCount(notices),
    banner: bannerNotice(notices),
    markRead,
    markUnread,
    markAllRead,
    dismissBanner,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useNotices(): NoticeContext | null {
  return useContext(Ctx);
}

function Avatar({ avatar }: { avatar: NoticeAvatar }) {
  return avatar.kind === 'system' ? (
    <span className="nx-av nx-av-tile" aria-hidden="true">
      <Icon name={avatar.icon} size={16} />
    </span>
  ) : (
    <span className="nx-av" aria-hidden="true">
      {avatar.initials}
    </span>
  );
}

function EventTile({ event }: { event: NoticeEvent }) {
  return (
    <div className="nx-ev">
      <div className="nx-ev-date" aria-hidden="true">
        <span className="nx-ev-dow">{event.dow}</span>
        <span className="nx-ev-day">{event.day}</span>
      </div>
      <div className="nx-ev-info">
        <div className="nx-ev-title">{event.title}</div>
        <div className="nx-ev-when">
          <span className="nx-sr">
            {event.dow} {event.day},{' '}
          </span>
          {event.when}
        </div>
      </div>
    </div>
  );
}

function Row({ row, open, uid, onToggle, onUnread, onCta }: { row: NoticeRow; open: boolean; uid: string; onToggle: () => void; onUnread: () => void; onCta: () => void }) {
  const key = `${uid}-${row.id}`;
  return (
    <li className="nt" data-unread={row.unread ? 'true' : undefined} data-open={open ? 'true' : undefined}>
      <span className="nt-dot" aria-hidden="true" />
      <Avatar avatar={row.avatar} />
      <div className="nt-main">
        <button type="button" className="nt-toggle" aria-expanded={open} aria-controls={`${key}-more`} aria-describedby={`${key}-text`} onClick={onToggle}>
          <span className="nt-top">
            {row.unread ? <span className="nx-sr">Unread.</span> : null}{' '}
            <span className="nt-sender">{row.sender}</span>{' '}
            <time className="nt-time" dateTime={row.iso}>
              {row.rel}
              <span className="nx-sr">.</span> <span className="nx-tip">{row.abs}</span>
              <span className="nx-sr">.</span>{' '}
            </time>
            <Icon name="chevD" size={16} className="nt-chev" />
          </span>
          <span className="nt-title">{row.title}</span>
        </button>
        <p className="nt-text" id={`${key}-text`}>
          {row.body}
        </p>
        <div className="nt-more" id={`${key}-more`}>
          <div>
            {row.event ? (
              <div className="nt-ev">
                <EventTile event={row.event} />
              </div>
            ) : null}
            <p className="nt-abs">
              <Icon name="clock" size={13} />
              <span>
                <span className="nx-sr">Sent{' '}</span>
                {row.abs}
              </span>
            </p>
          </div>
        </div>
        {row.cta || open ? (
          <div className="nt-actions">
            {row.cta ? (
              <a className="nx-btn nt-cta" href={row.cta.href} onClick={onCta}>
                {row.cta.label}
              </a>
            ) : null}
            {open ? (
              <button type="button" className="nx-btn nx-btn-ghost nt-unread" onClick={onUnread}>
                Mark as Unread
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function EmptyArt() {
  return (
    <svg className="np-art" viewBox="0 0 132 96" fill="none" aria-hidden="true" focusable="false">
      <path d="M24 10a54 54 0 0 0 0 76" stroke="var(--nt-border)" strokeWidth="2" strokeLinecap="round" />
      <path d="M108 10a54 54 0 0 1 0 76" stroke="var(--nt-border)" strokeWidth="2" strokeLinecap="round" />
      <path d="M38 22a36 36 0 0 0 0 52" stroke="var(--nt-border-strong)" strokeWidth="2" strokeLinecap="round" />
      <path d="M94 22a36 36 0 0 1 0 52" stroke="var(--nt-border-strong)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="66" cy="48" r="22" fill="var(--nt-mint-soft)" />
      <path d="M57 48.5l6 6 12-13" stroke="var(--nt-brand)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Empty({ next }: { next: NextBuild | null }) {
  return (
    <div className="np-empty">
      <EmptyArt />
      <h3 className="np-empty-title">You’re All Caught Up</h3>
      <p className="np-empty-text">Announcements, live build reminders and replays will show up here.</p>
      {next ? (
        <div className="np-next">
          <p className="np-next-k">
            <Icon name="radio" size={16} />
            Next Live Build
          </p>
          <EventTile event={next} />
          <CalMenu label="Add to Calendar" items={next.calendar} variant="wk-btn-secondary wk-btn-sm" />
        </div>
      ) : null}
    </div>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])';

function Panel({ ctx, sheet, state, onClose }: { ctx: NoticeContext; sheet: boolean; state: 'open' | 'closing'; onClose: () => void }) {
  const uid = useId();
  const panel = useRef<HTMLElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const groups = noticeGroups(ctx.notices, ctx.now, ctx.sessions);
  const has = groups.length > 0;
  const chip = unreadChip(ctx.unread);
  const closing = state === 'closing';

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);

  // The sheet covers the page: the page behind it does not scroll while it is open.
  useEffect(() => {
    if (!sheet || closing) return undefined;
    const els = [document.documentElement, document.body];
    const before = els.map((el) => el.style.overflow);
    els.forEach((el) => (el.style.overflow = 'hidden'));
    return () => els.forEach((el, i) => (el.style.overflow = before[i] ?? ''));
  }, [sheet, closing]);

  // The sheet is modal: Tab and Shift+Tab stay inside it.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!sheet || e.key !== 'Tab') return;
    const root = panel.current;
    if (!root) return;
    const stops = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[hidden],[inert]'));
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) {
      e.preventDefault();
      return;
    }
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === root || !root.contains(at))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (at === last || !root.contains(at))) {
      e.preventDefault();
      first.focus();
    }
  };

  const toggle = (row: NoticeRow) => {
    const opening = openId !== row.id;
    setOpenId(opening ? row.id : null);
    if (opening && row.unread) ctx.markRead(row.id);
  };
  const unread = (row: NoticeRow, at: HTMLElement) => {
    ctx.markUnread(row.id);
    setOpenId(null);
    setSaid('Marked as unread');
    at.closest('.nt')?.querySelector<HTMLElement>('.nt-toggle')?.focus({ preventScroll: true });
  };
  const allRead = () => {
    if (!ctx.unread) return;
    ctx.markAllRead();
    setSaid('All notifications marked as read');
  };

  const markAll = (
    <button type="button" className="nx-btn nx-btn-ghost np-markall" aria-disabled={ctx.unread ? 'false' : 'true'} onClick={allRead}>
      <Icon name="check" size={16} />
      Mark All as Read
    </button>
  );

  return (
    <section
      ref={panel}
      className="np"
      id="sh-notices-panel"
      role="dialog"
      aria-modal={sheet ? 'true' : 'false'}
      aria-labelledby={`${uid}-title`}
      aria-hidden={closing ? 'true' : undefined}
      inert={closing}
      tabIndex={-1}
      data-sheet={sheet ? 'true' : undefined}
      data-state={state}
      onKeyDown={onKeyDown}
    >
      <div className="np-top">
        <div className="np-head">
          <h2 className="np-title" id={`${uid}-title`}>
            Notifications
          </h2>
          {!sheet && chip ? <span className="nx-chip">{chip}</span> : null}
          <span className="np-grow" />
          {!sheet && has ? markAll : null}
          <button type="button" className="nx-iconbtn np-close" aria-label="Close Notifications" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>
        {sheet && has ? (
          <div className="np-sub">
            {chip ? <span className="nx-chip">{chip}</span> : <span className="np-allread">All Read</span>}
            {markAll}
          </div>
        ) : null}
      </div>
      <div className="np-body">
        {has ? (
          groups.map((g) => (
            <div key={g.label} className="np-day">
              <h3 className="np-group">{g.label}</h3>
              <ul className="np-list" role="list">
                {g.rows.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    uid={uid}
                    open={openId === row.id}
                    onToggle={() => toggle(row)}
                    onUnread={() => unread(row, document.activeElement as HTMLElement)}
                    onCta={() => ctx.markRead(row.id)}
                  />
                ))}
              </ul>
            </div>
          ))
        ) : (
          <Empty next={ctx.nextBuild} />
        )}
      </div>
      <div className="nx-sr" aria-live="polite">
        {said}
      </div>
    </section>
  );
}

export function NoticeBell({ place }: { place: 'bar' | 'brand' }) {
  const ctx = useNotices();
  const root = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const width = useViewportWidth();
  const phone = width <= 900;
  const sheet = width < SHEET_BELOW;
  const ownsPanel = phone ? place === 'brand' : place === 'bar';
  const open = Boolean(ctx?.open) && ownsPanel;
  const setOpen = ctx?.setOpen;
  // The panel stays in the page while it leaves (180ms, or the sheet's 260ms), then goes. At once with reduced motion.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setShown(true);
      return undefined;
    }
    if (!shown) return undefined;
    if (reducedMotion()) {
      setShown(false);
      return undefined;
    }
    const t = setTimeout(() => setShown(false), sheet ? SHEET_MS : PANEL_MS);
    return () => clearTimeout(t);
    // The width is read as the panel closes; a resize while it leaves changes nothing.
  }, [open, shown]);

  const close = useCallback(
    (focusBell: boolean) => {
      setOpen?.(false);
      if (focusBell) bell.current?.focus({ preventScroll: true });
    },
    [setOpen],
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // A menu open inside the panel (Add to Calendar) takes the first Escape.
      if (document.querySelector('#sh-notices-panel [aria-haspopup][aria-expanded="true"]')) return;
      close(true);
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (root.current?.contains(t) || document.getElementById('sh-notices-panel')?.contains(t)) return;
      close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, close]);

  if (!ctx) return null;
  const badge = bellBadge(ctx.unread);
  const panel =
    open || shown ? <Panel ctx={ctx} sheet={sheet} state={open ? 'open' : 'closing'} onClose={() => close(true)} /> : null;
  return (
    <div className="sh-notices" data-place={place} ref={root}>
      <button
        ref={bell}
        type="button"
        className="sh-bell"
        aria-label={bellLabel(ctx.unread)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? 'sh-notices-panel' : undefined}
        onClick={() => (ctx.open ? close(false) : ctx.setOpen(true))}
      >
        <Icon name="bell" size={18} />
        <span className="sh-bell-word">Notifications</span>
        {badge ? <span className="sh-count">{badge}</span> : null}
      </button>
      {panel ? (sheet ? createPortal(<div className="np-sheet">{panel}</div>, document.body) : <div className="np-pop">{panel}</div>) : null}
    </div>
  );
}

export function NoticeBanner() {
  const ctx = useNotices();
  const stack = useViewportWidth() < SHEET_BELOW;
  const n = ctx?.banner;
  if (!ctx || !n) return null;
  const cta = n.ctaLabel && n.ctaHref ? { label: n.ctaLabel, href: n.ctaHref } : null;
  return (
    <div className="sh-banner" role="region" aria-label="Newest Notification" data-stack={stack ? 'true' : undefined}>
      <Avatar avatar={noticeAvatar(n.senderName, noticeKind(n))} />
      <p className="sh-banner-copy">
        <span className="sh-banner-sender">{n.senderName}</span>
        <span className="sh-banner-title">{n.title}</span>
        <span className="sh-banner-text">{n.body}</span>
      </p>
      <div className="sh-banner-actions">
        {cta ? (
          <a className="nx-btn nx-btn-primary" href={cta.href} onClick={() => ctx.markRead(n.id)}>
            {cta.label}
          </a>
        ) : (
          <button type="button" className="nx-btn nx-btn-primary" onClick={() => ctx.setOpen(true)}>
            View
          </button>
        )}
        <button type="button" className="nx-iconbtn" aria-label="Dismiss" onClick={() => ctx.dismissBanner(n.id)}>
          <Icon name="x" size={16} />
        </button>
      </div>
    </div>
  );
}
