// D-277: a session's replay, in a drawer on the v3 week page and the Schedule. "Watch replay" opens it (a side sheet on
// a desktop, a bottom sheet on a phone), and so does `?replay=<sessionId>` on load, so a link can go straight to it.
//
// The drawer is the brand's (05): Esc, the scrim and Close shut it, focus stays inside it and goes back where it was, it
// is a modal dialog, and it honours reduced motion. Its head is the intake drawer's. What it holds is the session's
// replay link as the learner's snapshot carries it (`replayTargetOf`):
//   - an HLS manifest or a video file (a recording uploaded through Attach Replay is one, same-origin) plays here, in
//     the v2 replay player's engine (`HlsEngine`), with its controls: the seek bar (arrow keys move it 10 seconds),
//     play and pause, back 10 seconds, the time and the speed. The position is saved as the v2 player saves it;
//   - a page on another site (Zoom, Vimeo, YouTube, Loom) is a card whose button opens it in a new tab.
// Nothing plays before the drawer opens: the player is drawn only inside it. It starts when the drawer opens, and on
// close it pauses and lets go of the recording (the engine is destroyed and the element's source dropped).
import './replay-drawer.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useSearchParams } from 'react-router';
import { fmt } from '@ai/core';
import { Drawer } from '@brand/ai-motion';
import type { MotionStyle } from '@brand/ai-motion';
import { Icon } from '../../../components/Icon';
import { HlsEngine } from '../../../components/replay/HlsEngine';
import { SPEEDS } from '../../../components/replay/engine';
import { usePulseSurface } from '../../../shell/learner/useActivePulse';
import { track } from '../../../shell/learner/useLearnerEvents';
import type { Speed, VideoEngine } from '../../../components/replay/engine';
import { SAVE_EVERY, loadPos, savePos } from '../../../components/replay/position';
import type { CourseSession } from '../../course/Course.vm';
import { REPLAY } from '../Replay.vm';
import { REPLAY_PARAM, replayTargetOf } from './schedule.vm';
import type { ReplayTarget } from './schedule.vm';
import { NO_TAP } from './tap';

/** The drawer's words. Labels Title Case, descriptions sentence case, as the learner pages write them. */
export const REPLAY_DRAWER = {
  kicker: (t: Pick<ReplayTarget, 'week' | 'kind'>): string => `Replay · Week ${t.week} · ${t.kind}`,
  label: (title: string): string => `Replay of ${title}`,
  close: 'Close',
  play: 'Play',
  pause: 'Pause',
  back: REPLAY.back,
  seek: REPLAY.seek,
  speed: REPLAY.speed,
  watchReplay: REPLAY.watchReplay,
  elsewhere: (site: string): string => `Watch on ${site}`,
  elsewhereText: (site: string): string => `This recording plays on ${site}. It opens in a new tab.`,
} as const;

/** The site a replay link opens, by name: "Zoom", "Vimeo", "YouTube", "Loom", else its host without "www.". */
export function siteOf(href: string): string {
  let host = '';
  try {
    host = new URL(href).hostname.toLowerCase();
  } catch {
    return '';
  }
  const is = (d: string) => host === d || host.endsWith(`.${d}`);
  if (is('zoom.us')) return 'Zoom';
  if (is('vimeo.com')) return 'Vimeo';
  if (is('youtube.com') || is('youtu.be')) return 'YouTube';
  if (is('loom.com')) return 'Loom';
  return host.replace(/^www\./, '');
}

/** Where a session's position is saved: the v2 player's key (`ai-lms-pos-…`), for the session. */
const posId = (sessionId: string): string => `session-${sessionId}`;

/** Let the element go: no source, so the browser stops fetching and buffering it. */
function unload(media: HTMLVideoElement): void {
  media.removeAttribute('src');
  try {
    media.load();
  } catch {
    /* a runtime without a media pipeline */
  }
}

/**
 * The player: a manifest or a file in its own `<video>`, driven by `HlsEngine` (the v2 player's engine, which learns
 * the recording's length from its metadata). Built when `active` turns on and torn down when it turns off, so the
 * drawer's exit animation never plays sound and a closed drawer holds nothing.
 */
export function SessionPlayer({ sessionId, title, source, active }: { sessionId: string; title: string; source: { kind: 'hls' | 'file'; src: string }; active: boolean }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const engine = useRef<VideoEngine | null>(null);
  const [t, setT] = useState(() => loadPos(posId(sessionId)));
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const pos = useRef(t);
  pos.current = t;
  const rate = useRef(speed);
  rate.current = speed;
  // D-282: while the replay is open, its time is Replay's (spec § 7).
  usePulseSurface('replay', active);

  useLayoutEffect(() => {
    const media = video.current;
    if (!active || !media) return undefined;
    const id = posId(sessionId);
    const e = new HlsEngine({ src: source.src, dur: 0, t: pos.current, media, direct: source.kind === 'file', learnDuration: true });
    engine.current = e;
    e.setRate(rate.current);
    let ticks = 0;
    const offTime = e.onTime((x) => {
      setT(x);
      if (++ticks % SAVE_EVERY === 0) savePos(id, x);
    });
    const offEnded = e.onEnded(() => setPlaying(false));
    const offDur = e.onDuration((d) => setDur(d));
    // D-280: one replay_play each time the drawer opens and the replay starts.
    let tracked = false;
    const onPlay = () => {
      setPlaying(true);
      if (!tracked) track('replay_play', { target: sessionId });
      tracked = true;
    };
    const onPause = () => setPlaying(false);
    media.addEventListener('play', onPlay);
    media.addEventListener('pause', onPause);
    // The drawer opening is the viewer's ask: it starts. A browser that refuses (a deep link with no click) leaves the
    // play button showing.
    e.play();
    const save = () => savePos(id, pos.current);
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
      e.pause();
      offTime();
      offEnded();
      offDur();
      e.destroy();
      media.removeEventListener('play', onPlay);
      media.removeEventListener('pause', onPause);
      unload(media);
      engine.current = null;
      setPlaying(false);
    };
  }, [active, sessionId, source.kind, source.src]);

  useEffect(() => {
    engine.current?.setRate(speed);
  }, [speed]);

  const seek = useCallback(
    (to: number) => {
      const e = engine.current;
      if (!e) return;
      const next = dur ? Math.max(0, Math.min(dur, to)) : Math.max(0, to);
      e.seek(next);
      setT(next);
    },
    [dur],
  );
  const toggle = () => {
    const e = engine.current;
    if (!e) return;
    if (playing) {
      e.pause();
      return;
    }
    if (dur > 0 && t >= dur) seek(0);
    e.play();
  };
  const onBar = (ev: MouseEvent<HTMLDivElement>) => {
    const box = ev.currentTarget.getBoundingClientRect();
    if (box.width > 0 && dur) seek(((ev.clientX - box.left) / box.width) * dur);
  };
  const onKey = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key === 'ArrowLeft') seek(t - 10);
    else if (ev.key === 'ArrowRight') seek(t + 10);
    else return;
    ev.preventDefault();
  };
  const cycle = () => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length] as Speed);
  const known = dur > 0;
  const time = known ? fmt.clock(t) : '--:--';
  const total = known ? fmt.clock(dur) : '--:--';
  const pct = known ? `${Math.min(100, (t / dur) * 100).toFixed(2)}%` : '0%';

  return (
    <div className="rd-player" data-replay={source.kind} data-playing={playing ? 'true' : undefined}>
      {/* The stage is a bare click target, as the v2 player's poster is: the labelled button below does the same. */}
      <div className="rd-stage" onClick={toggle}>
        <video ref={video} className="rd-video" playsInline preload="metadata" aria-label={title} />
        {playing ? null : (
          <span className="rd-big" aria-hidden="true">
            <span>
              <Icon name="play" size={22} filled />
            </span>
          </span>
        )}
      </div>
      <div
        className="rd-seek"
        role="slider"
        tabIndex={0}
        aria-label={REPLAY_DRAWER.seek}
        aria-valuemin={0}
        aria-valuemax={Math.floor(dur)}
        aria-valuenow={Math.floor(t)}
        aria-valuetext={`${time} / ${total}`}
        data-wait={known ? undefined : 'true'}
        onClick={onBar}
        onKeyDown={onKey}
        style={{ '--pct': pct } as CSSProperties}
      >
        <span className="rd-rail" />
        <span className="rd-fill" />
        <span className="rd-thumb" />
      </div>
      <div className="rd-row">
        <button type="button" className="wk-btn wk-btn-primary rd-ib" aria-label={playing ? REPLAY_DRAWER.pause : REPLAY_DRAWER.play} onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} size={16} filled />
        </button>
        <button type="button" className="wk-btn wk-btn-secondary rd-ib" aria-label={REPLAY_DRAWER.back} onClick={() => seek(t - 10)}>
          <Icon name="reset" size={16} strokeWidth={1.9} />
        </button>
        <span className="rd-time">{`${time} / ${total}`}</span>
        <button type="button" className="wk-btn wk-btn-secondary" aria-label={REPLAY_DRAWER.speed} onClick={cycle}>
          {`${speed}×`}
        </button>
      </div>
    </div>
  );
}

/** A recording on another site: a card whose one button opens it in a new tab, never this page. */
function ElsewhereCard({ href }: { href: string }) {
  const site = siteOf(href);
  return (
    <div className="rd-card" data-replay="link">
      <span className="rd-card-ic" aria-hidden="true">
        <Icon name="video" size={20} />
      </span>
      <div>
        <b>{REPLAY_DRAWER.elsewhere(site)}</b>
        <p>{REPLAY_DRAWER.elsewhereText(site)}</p>
      </div>
      <a className="wk-btn wk-btn-primary" href={href} target="_blank" rel="noopener">
        <Icon name="ext" size={14} />
        {REPLAY_DRAWER.watchReplay}
      </a>
    </div>
  );
}

/** The drawer for one session's replay. `open` false plays its exit, the player already let go. */
export function ReplayDrawer({ target, open, onClose }: { target: ReplayTarget; open: boolean; onClose: () => void }) {
  const { source } = target;
  return (
    <div data-ai="replay" id="rd-host" data-drawer={open ? 'open' : undefined}>
      <Drawer open={open} onClose={onClose} label={REPLAY_DRAWER.label(target.title)} className="rd-drawer">
        <header className="fm-head aim-in" style={{ '--i': 0 } as MotionStyle}>
          <div>
            <p className="fm-kick">{REPLAY_DRAWER.kicker(target)}</p>
            <h2 className="fm-title">{target.title}</h2>
            <p className="fm-sub">{target.when}</p>
          </div>
          <button className="fm-close" type="button" onClick={onClose}>
            {REPLAY_DRAWER.close}
          </button>
        </header>
        <div className="rd-body aim-in" style={{ '--i': 1 } as MotionStyle}>
          {source.kind === 'link' ? (
            <ElsewhereCard href={source.href} />
          ) : (
            <SessionPlayer sessionId={target.id} title={target.title} source={source} active={open} />
          )}
        </div>
      </Drawer>
    </div>
  );
}

/**
 * The page's replay drawer, from its address: `?replay=<sessionId>` opens it for one of the learner's sessions with a
 * replay to watch (`replayTargetOf`; anything else opens nothing), and closing it takes the query off. A Watch replay
 * click on this page (`a.sc-replay`, whose address is this page's with the query) opens it in place, as `?form=intake`
 * opens the intake drawer: the address changes with `replace`, so Back leaves the page rather than reopening it. A
 * click with a modifier key is the browser's (a new tab lands on the same drawer). A capture listener, not a wrapper,
 * so the package's markup stays as it is. Drawn as the app's sibling, a portal to <body>, with the frame's exemption
 * from the phone tap floor (NO_TAP), as the intake drawer is.
 */
export function useReplayDrawer(sessions: readonly CourseSession[], now: number): ReactNode {
  const [params, setParams] = useSearchParams();
  const here = useRef('');
  here.current = useLocation().pathname;
  const asked = params.get(REPLAY_PARAM);
  const target = useMemo(() => replayTargetOf(sessions, asked, now), [sessions, asked, now]);
  const set = useRef(setParams);
  set.current = setParams;
  const show = useCallback((id: string | null) => {
    set.current(
      (q) => {
        const next = new URLSearchParams(q);
        if (id) next.set(REPLAY_PARAM, id);
        else next.delete(REPLAY_PARAM);
        return next;
      },
      { replace: true },
    );
  }, []);

  useEffect(() => {
    const onClick = (e: globalThis.MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a.sc-replay[href]') as HTMLAnchorElement | null;
      if (!a) return;
      const url = new URL(a.href, window.location.href);
      const id = url.searchParams.get(REPLAY_PARAM);
      if (!id || url.origin !== window.location.origin || url.pathname !== here.current) return;
      e.preventDefault();
      e.stopPropagation();
      show(id);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [show]);

  // The last session shown stays in the drawer while it plays its exit.
  const last = useRef<ReplayTarget | null>(null);
  if (target) last.current = target;
  const shown = last.current;
  if (!shown) return null;
  return createPortal(
    <div style={NO_TAP}>
      <ReplayDrawer key={shown.id} target={shown} open={!!target} onClose={() => show(null)} />
    </div>,
    document.body,
  );
}
