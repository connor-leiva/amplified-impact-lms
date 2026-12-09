// D-226: the learner frame when v3 draws (`v3On`): the package's `AppShell` around the page, fed by `shellProps`.
// Wiring only. The markup and the CSS are the package's; what this file adds draws nothing of its own:
//   - the package's links are plain anchors (the mockup is one page), so a click on an in-app address is handed to
//     the router here instead of reloading the app; a calendar menu's Google and Outlook links open a new tab, as
//     today's do; the Join link asks the join route for the Zoom URL at click time, as `Join` does today;
//   - the account button opens today's account `Menu` (C-01), whose panel is not in the mockup and keeps its styles;
//   - a page that isn't a v3 page (Home, Skill library, Team Hub, Resource vault, an AI Employee: Q-09) keeps
//     today's frame tokens around it, so it draws as it does today, inside the new shell.
// Loaded lazily from `LearnerShell`, so its stylesheets reach only a learner v3 draws for: `lms.tokens.css` sets
// `interpolate-size` on `:root`, which would change today's pages' transitions.
import './frame.css';
import './lms.tokens.css';
import './lms.css';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { upcomingSessions } from '@ai/core/learner';
import { Menu } from '../../../components/r2/Menu';
import type { MenuEntry, MenuGroup, MenuPlacement } from '../../../components/r2/Menu';
import { useToaster } from '../../../components/primitives/Toaster';
import { useJoin } from '../../../data/join';
import { saveIcs } from '../ics';
import { useSessionZooms, withSessionZooms } from '../session-zooms';
import { LABELS, icsEvents } from '../learn.vm';
import { learnSchedule, LEARN_ROOT } from '../routes';
import { AppShell } from './AppShell';
import { NoticeBanner, NoticeBell, Notices } from '../notices/Notices';
import { nextBuildOf } from '../notices/notices.vm';
import { KEEP_TAP, NO_TAP, TODAY_TAP } from './tap';
import { IconSprite } from './Icons';
import { LOGOS } from './logos';
import { calendarOf, currentOf, joinOfHref, shellProps } from './shell.vm';
import type { ShellInput } from './shell.vm';

export interface V3FrameProps {
  input: Omit<ShellInput, 'logos' | 'account' | 'saveIcs'>;
  pathname: string;
  /** The person's stored sidebar choice (D-185) and how to store a new one (B-43). */
  collapsed: boolean;
  onCollapse: (on: boolean) => void;
  /** Today's account menu, as `LearnerShell` builds it. */
  menu: readonly (MenuEntry | MenuGroup)[];
  /** The page under the shell is a v3 page: it carries its own `[data-ai]` frame. */
  v3Page: boolean;
  theme: 'light' | 'dark';
  children: ReactNode;
}

const ACCOUNT = '.sh-acct';

// The tap floor's exemption (D-225): `tap.ts`.

/** Where the account menu opens from the sidebar block: up and to the right on a desktop, above it on a phone. */
export function accountAnchor(r: DOMRect, width: number): { style: CSSProperties; placement: MenuPlacement } {
  const phone = width <= 900;
  return phone
    ? { placement: 'above', style: { position: 'fixed', top: r.top, left: r.right, width: 0, height: 0, zIndex: 40 } }
    : { placement: 'above-right', style: { position: 'fixed', top: r.bottom, left: r.right, width: 0, height: 0, zIndex: 40 } };
}

function useAnchor(open: boolean): { style: CSSProperties; placement: MenuPlacement } | null {
  const [at, setAt] = useState<{ style: CSSProperties; placement: MenuPlacement } | null>(null);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const r = document.querySelector(ACCOUNT)?.getBoundingClientRect();
      setAt(r ? accountAnchor(r, window.innerWidth) : null);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  return open ? at : null;
}

export function V3Frame({ input, pathname, collapsed, onCollapse, menu, v3Page, theme, children }: V3FrameProps) {
  const navigate = useNavigate();
  const join = useJoin();
  const { toast } = useToaster();
  const [account, setAccount] = useState(false);
  const anchor = useAnchor(account);
  const zooms = useSessionZooms();
  const sessions = useMemo(() => withSessionZooms(input.sessions, zooms), [input.sessions, zooms]);
  const shell = shellProps({
    ...input,
    sessions,
    logos: LOGOS,
    account: { open: account, onClick: () => setAccount((o) => !o) },
    saveIcs: (s) => saveIcs(icsEvents([s]), input.now),
  });

  // D-294: the drawer's empty state names the next live build, from the sessions the shell already holds.
  const build = input.nav.cohort ? upcomingSessions(sessions, input.now, 'build')[0] : undefined;
  const nextBuild = nextBuildOf(build, build ? calendarOf(build, () => saveIcs(icsEvents([build]), input.now)) : []);

  const onClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) {
        // A calendar menu's Google Calendar and Outlook: a new tab, as today's calendar links open.
        if (a.closest('.sc-menu') && /^https?:$/.test(url.protocol)) {
          e.preventDefault();
          window.open(url.href, '_blank', 'noopener');
        }
        return;
      }
      const sessionId = joinOfHref(url.pathname);
      if (sessionId) {
        e.preventDefault();
        const title = input.sessions.find((s) => s.id === sessionId)?.title ?? '';
        void join(sessionId, () => toast(`Opening Zoom · ${title}`, 'info'));
        return;
      }
      // Downloads and feeds (`/api/…`, `/calendar/…`) are the browser's; a hash on this page scrolls as it does.
      if (!url.pathname.startsWith(LEARN_ROOT)) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      e.preventDefault();
      navigate(url.pathname + url.search + url.hash);
    },
    [input.sessions, join, navigate, toast],
  );

  return (
    <div data-lms-v3="" onClick={onClick} style={KEEP_TAP}>
      <div style={NO_TAP}>
        <Notices now={input.now} nextBuild={nextBuild} sessions={input.nav.cohort ? sessions : undefined}>
        <AppShell
          shell={shell}
          current={currentOf(pathname)}
          hideNext={pathname === learnSchedule()}
          now={() => input.now}
          defaultCollapsed={collapsed}
          onCollapse={onCollapse}
          end={<NoticeBell place="bar" />}
          brandEnd={<NoticeBell place="brand" />}
        >
          <NoticeBanner />
          {v3Page ? (
            children
          ) : (
            // Today's page, with today's frame tokens. The shell's icons are the package's sprite, which a v3 page
            // draws itself; under today's page the frame draws it (it draws nothing on its own).
            <>
              <IconSprite />
              <div data-r2-scope="" data-learner-v2="" data-lv-theme={theme} style={TODAY_TAP}>
                {children}
              </div>
            </>
          )}
        </AppShell>
        </Notices>
      </div>
      {anchor ? (
        <div data-r2-scope="" data-learner-v2="" data-lv-theme={theme} style={anchor.style}>
          <Menu
            label={LABELS.account}
            items={menu}
            placement={anchor.placement}
            trigger={() => null}
            control={{
              open: account,
              onOpenChange: setAccount,
              anchor: () => document.querySelector<HTMLElement>(ACCOUNT),
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

export default V3Frame;
