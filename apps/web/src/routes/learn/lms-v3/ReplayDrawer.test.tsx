// D-277: the session replay drawer on the v3 week page and the Schedule. Watch replay opens it on the page (never a link
// back to the page), `?replay=<sessionId>` opens it on load, Esc, the scrim and Close shut it, focus stays inside it, the
// recording starts only once it opens and is paused and let go when it closes, and a page on another site is a card
// whose button opens it in a new tab.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { setViewerZone } from '@ai/core';
import type { CourseSession } from '../../course/Course.vm';
import { REPLAY_DRAWER, siteOf, useReplayDrawer } from './ReplayDrawer';

const B1 = Date.parse('2026-12-02T19:00:00Z');
const NOW = Date.parse('2026-12-05T17:00:00Z');
const KEY = 'uploads/2026/12/0f4c2a1e-1111-4222-8333-444455556666.mp4';
const UPLOAD = `https://lms.amplifiedimpact.io/api/files/course/${KEY}`;
const ZOOM = 'https://us02web.zoom.us/rec/share/week-one-build';

const session = (over: Partial<CourseSession> = {}): CourseSession => ({
  id: 'dec26-s1',
  n: 1,
  kind: 'build',
  week: 1,
  title: 'Map Your Spend Live Build',
  start: B1,
  mins: 90,
  replay: 'ready',
  replayUrl: UPLOAD,
  ...over,
});

let seen = '';
function Probe() {
  const loc = useLocation();
  seen = loc.pathname + loc.search;
  return null;
}
function Page({ sessions }: { sessions: CourseSession[] }) {
  const drawer = useReplayDrawer(sessions, NOW);
  return (
    <main>
      <a className="sc-week-a" href="/learn/week/1">
        Week 1
      </a>
      <a className="sc-replay" href="/learn/week/1?replay=dec26-s1">
        Watch replay
      </a>
      <Probe />
      {drawer}
    </main>
  );
}
const at = (url: string, sessions: CourseSession[] = [session()]) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Page sessions={sessions} />
    </MemoryRouter>,
  );

const dialog = () => screen.queryByRole('dialog');
const video = () => document.querySelector<HTMLVideoElement>('.rd-video');
let play: ReturnType<typeof vi.spyOn>;
let pause: ReturnType<typeof vi.spyOn>;
let load: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  setViewerZone('America/Chicago');
  // jsdom has no media pipeline: the element's play, pause and load are recorded, not run.
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  try {
    localStorage.clear();
  } catch {
    /* blocked storage */
  }
});
afterEach(() => {
  // Unmount while the element's methods are still recorded: a closed drawer lets go of its recording.
  cleanup();
  setViewerZone(null);
  vi.restoreAllMocks();
});

/** HAVE_METADATA, then the events the element fires as it loads and plays. */
function loaded(v: HTMLVideoElement, duration = 3600) {
  Object.defineProperty(v, 'readyState', { configurable: true, get: () => 1 });
  Object.defineProperty(v, 'duration', { configurable: true, get: () => duration });
  act(() => {
    v.dispatchEvent(new Event('durationchange'));
    v.dispatchEvent(new Event('loadedmetadata'));
  });
}

describe('the session replay drawer (D-277)', () => {
  it('opens from Watch replay on the page, with the session’s title and date, as a modal dialog', () => {
    at('/learn/week/1');
    expect(dialog()).toBeNull();
    // Nothing plays before the drawer opens: there is no player on the page at all.
    expect(video()).toBeNull();
    expect(play).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Watch replay'));
    const d = dialog()!;
    expect(d).toHaveAttribute('aria-modal', 'true');
    expect(d).toHaveAttribute('aria-label', 'Replay of Map Your Spend Live Build');
    expect(document.querySelector('#rd-host')).toHaveAttribute('data-drawer', 'open');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Map Your Spend Live Build');
    expect(d).toHaveTextContent('Replay · Week 1 · Live build');
    expect(d).toHaveTextContent('Wed, Dec 2 · 1:00 PM CT');
    // The page stays; the address carries the drawer.
    expect(seen).toBe('/learn/week/1?replay=dec26-s1');
  });

  it('plays an uploaded recording from this site, starting only once the drawer opens', () => {
    at('/learn/week/1');
    fireEvent.click(screen.getByText('Watch replay'));
    const v = video()!;
    expect(v.getAttribute('src')).toBe(`/api/files/course/${KEY}`);
    expect(v).toHaveAttribute('aria-label', 'Map Your Spend Live Build');
    expect(document.querySelector('.rd-player')).toHaveAttribute('data-replay', 'file');
    loaded(v);
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('slider', { name: REPLAY_DRAWER.seek })).toHaveAttribute('aria-valuetext', '0:00 / 1:00:00');
  });

  it('closes with Close, Esc and the scrim, taking the query off; it pauses and lets the recording go', async () => {
    for (const shut of [
      () => fireEvent.click(screen.getByRole('button', { name: REPLAY_DRAWER.close })),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => fireEvent.click(document.querySelector('.aim-drawer__scrim')!),
    ]) {
      const view = at('/learn/week/1?replay=dec26-s1');
      const v = video()!;
      loaded(v);
      pause.mockClear();
      load.mockClear();
      act(shut);
      expect(seen).toBe('/learn/week/1');
      expect(pause).toHaveBeenCalled();
      expect(v.hasAttribute('src')).toBe(false);
      expect(load).toHaveBeenCalled();
      expect(document.querySelector('#rd-host')).not.toHaveAttribute('data-drawer');
      await waitFor(() => expect(dialog()).toBeNull());
      view.unmount();
    }
  });

  it('keeps focus inside: Tab from the last control comes back to the first, and Shift+Tab the other way', () => {
    at('/learn/week/1?replay=dec26-s1');
    const d = dialog()!;
    const items = Array.from(d.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'));
    const first = items[0]!;
    const last = items[items.length - 1]!;
    expect(first).toHaveTextContent('Close');
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('?replay=<id> opens it on load; an id with nothing to watch opens nothing', () => {
    const view = at('/learn/week/1?replay=dec26-s1');
    expect(dialog()).not.toBeNull();
    view.unmount();
    for (const sessions of [
      [session({ replayUrl: undefined })],
      [session({ replay: 'processing' })],
      [session({ live: true })],
      [session({ id: 'dec26-s2' })],
    ]) {
      const v = at('/learn/week/1?replay=dec26-s1', sessions);
      expect(dialog()).toBeNull();
      expect(video()).toBeNull();
      v.unmount();
    }
  });

  it('a page on another site is a card whose button opens it in a new tab, never this page', () => {
    at('/learn/week/1?replay=dec26-s1', [session({ replayUrl: ZOOM })]);
    expect(video()).toBeNull();
    const card = document.querySelector('.rd-card')!;
    expect(card).toHaveTextContent('Watch on Zoom');
    expect(card).toHaveTextContent('This recording plays on Zoom. It opens in a new tab.');
    const a = screen.getByRole('link', { name: 'Watch Replay' });
    expect(a).toHaveAttribute('href', ZOOM);
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', 'noopener');
    // No link in the drawer leads back to the week's page.
    for (const x of dialog()!.querySelectorAll('a')) expect(x.getAttribute('href')).not.toContain('/learn/week/');
  });

  it('a manifest plays in the drawer too', () => {
    at('/learn/week/1?replay=dec26-s1', [session({ replayUrl: 'https://stream.example.com/r/week1.m3u8' })]);
    expect(document.querySelector('.rd-player')).toHaveAttribute('data-replay', 'hls');
    expect(video()).not.toBeNull();
  });

  it('with reduced motion it leaves at once', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: query.includes('reduce'), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as unknown as MediaQueryList,
    );
    at('/learn/week/1?replay=dec26-s1');
    fireEvent.keyDown(document, { key: 'Escape' });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(dialog()).toBeNull();
  });

  it('names the site a link opens', () => {
    expect(siteOf(ZOOM)).toBe('Zoom');
    expect(siteOf('https://vimeo.com/123')).toBe('Vimeo');
    expect(siteOf('https://youtu.be/abc')).toBe('YouTube');
    expect(siteOf('https://www.loom.com/share/abc')).toBe('Loom');
    expect(siteOf('https://www.example.com/r/1')).toBe('example.com');
  });
});
