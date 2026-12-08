// D-293: the learner's notification bell, panel, and optional banner. Drafts never arrive here.
// Marking read and dismissing the banner are stored per learner. Fixture mode draws nothing unless
// `?review=notices`, which is how a local review shows one sample. Http mode ignores that param.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { MOBILE_NUMBER_NOTICE, bannerNotice, fmt, unreadCount } from '@ai/core';
import type { LearnerNotice } from '@ai/core';
import { Icon } from '../../../components/Icon';
import { useViewportWidth } from '../../../shell/hooks';
import './notices.css';

/** Fixture builds only. Read at render so a test can stub the env. Http mode never treats the review param as data. */
const fixtureMode = (): boolean => import.meta.env.VITE_DATA_SOURCE === 'fixture';

interface NoticeContext {
  notices: LearnerNotice[];
  open: boolean;
  setOpen: (open: boolean) => void;
  unread: number;
  banner: LearnerNotice | null;
  markRead: (id: string) => void;
  dismissBanner: (id: string) => void;
}

const Ctx = createContext<NoticeContext | null>(null);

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

function isNotice(v: unknown): v is LearnerNotice {
  if (!v || typeof v !== 'object') return false;
  const n = v as LearnerNotice;
  return typeof n.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string' && typeof n.publishedAt === 'number';
}

async function postNotice(id: string, action: 'read' | 'dismiss'): Promise<boolean> {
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

export function Notices({ children }: { children: ReactNode }) {
  const location = useLocation();
  const review = fixtureMode() && new URLSearchParams(location.search).get('review') === 'notices';
  const [notices, setNotices] = useState<LearnerNotice[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (fixtureMode()) {
      setNotices(review ? [{ ...SAMPLE }] : []);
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
  }, [review]);

  const markRead = useCallback((id: string) => {
    let prev: LearnerNotice[] = [];
    setNotices((list) => {
      prev = list;
      return list.map((n) => (n.id === id ? { ...n, read: true } : n));
    });
    if (fixtureMode()) return;
    void postNotice(id, 'read').then((ok) => {
      if (!ok) setNotices(prev);
    });
  }, []);

  const dismissBanner = useCallback((id: string) => {
    let prev: LearnerNotice[] = [];
    setNotices((list) => {
      prev = list;
      return list.map((n) => (n.id === id ? { ...n, bannerDismissed: true } : n));
    });
    if (fixtureMode()) return;
    void postNotice(id, 'dismiss').then((ok) => {
      if (!ok) setNotices(prev);
    });
  }, []);

  const value: NoticeContext = {
    notices,
    open,
    setOpen,
    unread: unreadCount(notices),
    banner: bannerNotice(notices),
    markRead,
    dismissBanner,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useNotices(): NoticeContext | null {
  return useContext(Ctx);
}

export function NoticeBell({ place }: { place: 'bar' | 'brand' }) {
  const ctx = useNotices();
  const root = useRef<HTMLDivElement>(null);
  const phone = useViewportWidth() <= 900;
  const ownsPanel = phone ? place === 'brand' : place === 'bar';
  useEffect(() => {
    if (!ctx?.open || !ownsPanel) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ctx.setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) ctx.setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [ctx, ownsPanel]);
  if (!ctx) return null;
  const label = ctx.unread ? `Notifications, ${ctx.unread} unread` : 'Notifications';
  return (
    <div className="sh-notices" data-place={place} ref={root}>
      <button
        type="button"
        className="sh-bell"
        aria-label={label}
        aria-expanded={ownsPanel ? ctx.open : false}
        aria-controls={ownsPanel ? 'sh-notices-panel' : undefined}
        onClick={() => ctx.setOpen(!ctx.open)}
      >
        <Icon name="bell" size={16} />
        {ctx.unread ? <span className="sh-count">{ctx.unread}</span> : null}
        <span className="sh-bell-word">Notifications</span>
      </button>
      {ctx.open && ownsPanel ? (
        <div className="sh-panel" id="sh-notices-panel" role="dialog" aria-label="Notifications">
          <div className="sh-panel-h">
            <b>Notifications</b>
            <button type="button" className="sh-textbtn" onClick={() => ctx.setOpen(false)}>
              Close
            </button>
          </div>
          {ctx.notices.length === 0 ? <p className="sh-empty">No notifications yet.</p> : null}
          {ctx.notices.map((n) => (
            <article key={n.id} className="sh-item" data-read={n.read ? 'true' : 'false'}>
              <h3>{n.title}</h3>
              <p>{n.body}</p>
              <p className="sh-meta">
                <span>{n.senderName}</span>
                <span>{fmt.when(n.publishedAt)}</span>
                <span className="sh-state">{n.read ? 'Read' : 'Unread'}</span>
              </p>
              {n.ctaLabel && n.ctaHref ? (
                <a className="sh-cta" href={n.ctaHref} onClick={() => ctx.markRead(n.id)}>
                  {n.ctaLabel}
                </a>
              ) : null}
              {n.read ? null : (
                <button type="button" className="sh-textbtn" onClick={() => ctx.markRead(n.id)}>
                  Mark as Read
                </button>
              )}
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function NoticeBanner() {
  const ctx = useNotices();
  const n = ctx?.banner;
  if (!ctx || !n) return null;
  return (
    <div className="sh-banner" role="status">
      <Icon name="megaphone" size={18} />
      <div className="sh-banner-copy">
        <b>{n.title}</b>
        <p>{n.body}</p>
        <p className="sh-meta">
          <span>{n.senderName}</span>
          <span>{fmt.when(n.publishedAt)}</span>
        </p>
        {n.ctaLabel && n.ctaHref ? (
          <a className="sh-cta" href={n.ctaHref} onClick={() => ctx.markRead(n.id)}>
            {n.ctaLabel}
          </a>
        ) : null}
      </div>
      <button type="button" className="sh-textbtn" onClick={() => ctx.dismissBanner(n.id)}>
        Dismiss notification
      </button>
    </div>
  );
}
