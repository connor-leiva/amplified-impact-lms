// D-183: the replay on the learner portal's week page and live-build steps. The picture, the chapter chips
// and the transcript are the step page's own player (`step-page/VideoPlayer`), so a replay and a step
// video look the same. What it plays is unchanged: the module's manifest, else the recording staff
// attached, else a page on another site ("Watch Replay" in a new tab), else the ticker. Chapter times
// are the build steps (`checklist[i].t`), a seek never goes past `module.dur`, and the position is saved
// under the same key. It stays collapsed until the learner opens it.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { fmt } from '@ai/core';
import type { AIEmployee } from '@ai/core';
import { HlsEngine, createVideoEngine } from '../../components/replay/HlsEngine';
import type { VideoEngine } from '../../components/replay/engine';
import { SAVE_EVERY, loadPos, savePos } from '../../components/replay/position';
import type { ReplaySource } from '../../components/replay/source';
import { watchLength } from './Step.vm';
import { REPLAY, idleUi, weekReplay, withTranscript } from './Replay.vm';
import type { ReplayWho } from './Replay.vm';
import { Icon, IconSprite } from './step-page/Icons';
import { VideoPlayer } from './step-page/VideoPlayer';
import type { VideoTick } from './step-page/VideoPlayer';
import { V6_LABELS } from './step-page/StepPage.vm';
import type { SpCue, SpVideo } from './step-page/types';
import './step-page/step-page.css';
import './replay-player.css';

/** How a live-build step's "Watch at" reaches the player. */
export type SeekRef = MutableRefObject<((t: number, play: boolean) => void) | null>;

const openKey = (id: string) => `ai-lms-replay-open-${id}`;

function readOpen(id: string): boolean {
  try {
    return sessionStorage.getItem(openKey(id)) === '1';
  } catch {
    return false;
  }
}

function storeOpen(id: string, on: boolean) {
  try {
    sessionStorage.setItem(openKey(id), on ? '1' : '0');
  } catch {
    /* private mode */
  }
}

const reducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/**
 * The engine for what the replay is. A manifest or a video file plays in the poster's own video element
 * (HlsEngine; a file with `direct`). With nothing to play here, the ticker.
 */
function engineFor(source: ReplaySource, dur: number, t: number, media: HTMLVideoElement | null): VideoEngine {
  if (media && (source?.kind === 'hls' || source?.kind === 'file'))
    return new HlsEngine({ src: source.src, dur, t, media, direct: source.kind === 'file', learnDuration: true });
  return createVideoEngine({ dur, t });
}

function cuesOf(m: AIEmployee): SpCue[] {
  return m.transcript.map((x, i, all) => ({
    s: x[0],
    e: all[i + 1]?.[0] ?? x[0] + 4,
    text: x[1],
  }));
}

export function Replay({ who, m, now, seekRef, source = null }: { who: ReplayWho; m: AIEmployee; now: number; seekRef?: SeekRef; source?: ReplaySource }) {
  const playsHere = source?.kind === 'hls' || source?.kind === 'file';
  const link = source?.kind === 'link' ? source.href : null;
  const src = source?.kind === 'hls' || source?.kind === 'file' ? source.src : '';
  const kind = source?.kind ?? null;
  const media = kind === 'hls' || kind === 'file';

  const [open, setOpen] = useState(() => readOpen(m.id));
  const openRef = useRef(open);
  openRef.current = open;
  const setExpanded = useCallback((on: boolean) => {
    openRef.current = on;
    setOpen(on);
    storeOpen(m.id, on);
  }, [m.id]);

  const [ui, setUi] = useState(() => idleUi(m.dur ? Math.min(loadPos(m.id), m.dur) : playsHere ? loadPos(m.id) : 0));
  const [mediaDur, setMediaDur] = useState(0);
  const [started, setStarted] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const dur = m.dur || mediaDur;
  const engine = useRef<VideoEngine | null>(null);
  const root = useRef<HTMLElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const ticks = useRef(0);
  const pos = useRef(ui.t);
  pos.current = ui.t;
  const pending = useRef<{ t: number; play: boolean } | null>(null);
  const limitRef = useRef(m.dur);
  limitRef.current = m.dur > 0 ? m.dur : mediaDur;
  const clamp = useCallback((t: number) => {
    const limit = limitRef.current;
    return limit > 0 ? Math.max(0, Math.min(limit, t)) : Math.max(0, t);
  }, []);
  const patch = useCallback((p: Partial<typeof ui>) => setUi((prev) => ({ ...prev, ...p })), []);

  // The engine exists once the player is open, so a "Watch at" that opens it is applied on the next layout.
  useLayoutEffect(() => {
    if (!open || link) return undefined;
    const e = engineFor(kind === 'hls' || kind === 'file' ? { kind, src } : null, m.dur, pos.current, video.current);
    engine.current = e;
    ticks.current = 0;
    const offTime = e.onTime((t) => {
      const next = clamp(t);
      setUi((prev) => (prev.t === next ? prev : { ...prev, t: next }));
      if (++ticks.current % SAVE_EVERY === 0) savePos(m.id, next);
    });
    const offEnded = e.onEnded(() => patch({ playing: false }));
    const offDur = e.onDuration?.((d) => setMediaDur(d));
    const queued = pending.current;
    if (queued) {
      pending.current = null;
      const next = clamp(queued.t);
      e.seek(next);
      setUi((prev) => ({ ...prev, t: next, playing: queued.play }));
      if (queued.play) {
        e.play();
        if (media) setStarted(true);
        root.current?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }
    }
    return () => {
      e.pause();
      offTime();
      offEnded();
      offDur?.();
      e.destroy?.();
      engine.current = null;
    };
  }, [open, link, m.id, m.dur, src, kind, media, patch, clamp]);

  const seek = useCallback((t: number, play = false) => {
    const next = clamp(t);
    const e = engine.current;
    if (!openRef.current || !e || (!dur && !playsHere)) {
      pending.current = { t: next, play };
      if (!openRef.current) setExpanded(true);
      return;
    }
    e.seek(next);
    patch(play ? { t: next, playing: true } : { t: next });
    if (!play) return;
    e.play();
    if (media) setStarted(true);
    root.current?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [clamp, dur, playsHere, patch, media, setExpanded]);

  useLayoutEffect(() => {
    if (!seekRef) return undefined;
    seekRef.current = link ? null : seek;
    return () => {
      seekRef.current = null;
    };
  }, [seekRef, seek, link]);

  useEffect(() => {
    const save = () => savePos(m.id, pos.current);
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [m.id]);

  // A drag on the video's own bar stops at the module's length.
  useEffect(() => {
    const el = video.current;
    if (!el || !open || !(m.dur > 0)) return undefined;
    const onSeeked = () => {
      if (el.currentTime > m.dur + 0.05) {
        el.currentTime = m.dur;
        engine.current?.seek(m.dur);
      }
    };
    el.addEventListener('seeked', onSeeked);
    return () => el.removeEventListener('seeked', onSeeked);
  }, [open, m.dur, started, src]);

  useEffect(() => {
    const el = video.current;
    if (!el || !open) return undefined;
    const on = () => setBuffering(true);
    const off = () => setBuffering(false);
    el.addEventListener('waiting', on);
    el.addEventListener('playing', off);
    el.addEventListener('canplay', off);
    return () => {
      el.removeEventListener('waiting', on);
      el.removeEventListener('playing', off);
      el.removeEventListener('canplay', off);
    };
  }, [open, src]);

  const r = weekReplay(who, m, now, ui, mediaDur);
  const v = r.player;
  const shown = withTranscript(m);
  const cues = cuesOf(shown);
  const model: SpVideo = {
    id: m.id,
    title: v.title,
    ...(dur > 0 ? { sectionLength: watchLength(dur), clock: fmt.clock(dur), durationS: dur } : {}),
    playLabel: link ? REPLAY.watchReplay : v.title || V6_LABELS.watch,
    ...(media ? { src, type: kind === 'hls' ? 'application/vnd.apple.mpegurl' : 'video/mp4' } : {}),
    ariaLabel: v.title,
    chapters: m.checklist.map((s) => ({ t: s.t, label: s.ch })),
    cues,
    masthead: {
      kicker: typeof v.n === 'number' ? `Week ${v.n}` : 'Session',
      title: v.title,
      sub: v.sub,
    },
  };
  const tick: VideoTick = { t: ui.t, force: undefined };

  const onPlay = () => {
    const e = engine.current;
    if (!e || (!dur && !playsHere)) return;
    const atEnd = dur > 0 && ui.t >= dur - 0.05;
    if (media) {
      if (atEnd) e.seek(0);
      e.play();
      setStarted(true);
      patch(atEnd ? { playing: true, t: 0 } : { playing: true });
      return;
    }
    if (ui.playing) {
      e.pause();
      patch({ playing: false });
      return;
    }
    if (atEnd) e.seek(0);
    e.play();
    patch(atEnd ? { playing: true, t: 0 } : { playing: true });
  };

  return (
    <section ref={root} className="rp" aria-label={REPLAY.section} data-replay={kind ?? 'ticker'} data-replay-player="" data-open={open ? 'true' : 'false'}>
      <IconSprite />
      <p className="sr">{v.indeterminate ? '--:-- / --:--' : `${v.time} / ${v.total}`}</p>
      <button type="button" className="rp-bar" aria-expanded={open} aria-controls={open ? `rp-${m.id}-player` : undefined} onClick={() => setExpanded(!open)}>
        <span className="rp-k">{REPLAY.summary}</span>
        <span className="rp-dot" aria-hidden="true">·</span>
        <span className="rp-title">{v.title}</span>
        {dur > 0 ? (
          <>
            <span className="rp-dot" aria-hidden="true">·</span>
            <span className="rp-time">{fmt.clock(dur)}</span>
          </>
        ) : null}
        <span className="rp-dot" aria-hidden="true">·</span>
        <span className="rp-go">{REPLAY.watchTheReplay}</span>
        <Icon name="chev" className="chev" />
      </button>
      {open ? (
        <div id={`rp-${m.id}-player`}>
          <VideoPlayer
            video={model}
            labels={V6_LABELS}
            videoRef={video}
            tick={tick}
            started={started && media}
            buffering={buffering}
            onPlay={onPlay}
            onSeek={(t, andPlay) => { if (!link) seek(t, !!andPlay); }}
            transcriptKey={`replay-${m.id}-transcript`}
            idPrefix={`rp-${m.id}-`}
            emptyTranscript={shown.transcript.length ? undefined : REPLAY.noTranscript}
            playHref={link ?? undefined}
          />
        </div>
      ) : null}
    </section>
  );
}
