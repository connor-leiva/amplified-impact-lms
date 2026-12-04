// D-183: how the player reads a replay's link.
import { describe, expect, it } from 'vitest';
import { classifyReplayUrl, replaySource, sessionReplaySource, videoBlockSource } from './source';

describe('the replay link, classified (D-183)', () => {
  it('plays an HLS manifest and a video file; offers any other page as a link @parity:E-1', () => {
    expect(classifyReplayUrl('https://stream.example.com/r/week1.m3u8')).toEqual({ kind: 'hls', src: 'https://stream.example.com/r/week1.m3u8' });
    expect(classifyReplayUrl('https://cdn.example.com/r/week1.M3U8?token=abc')).toEqual({ kind: 'hls', src: 'https://cdn.example.com/r/week1.M3U8?token=abc' });
    expect(classifyReplayUrl('https://cdn.example.com/r/week1.mp4')).toEqual({ kind: 'file', src: 'https://cdn.example.com/r/week1.mp4' });
    expect(classifyReplayUrl('https://cdn.example.com/r/week1.webm#t=10')).toEqual({ kind: 'file', src: 'https://cdn.example.com/r/week1.webm#t=10' });
    for (const page of [
      'https://us02web.zoom.us/rec/share/abc123',
      'https://vimeo.com/123456789',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://www.loom.com/share/abc',
      'https://example.com/replays/week-1',
      'https://example.com/watch?file=week1.mp4',
    ])
      expect(classifyReplayUrl(page)).toEqual({ kind: 'link', href: new URL(page).href });
  });

  it('ignores anything that isn’t an http(s) address', () => {
    for (const bad of ['javascript:alert(1)', 'data:video/mp4;base64,AAAA', 'ftp://example.com/a.mp4', 'not a url', '', null, undefined]) expect(classifyReplayUrl(bad)).toBeNull();
  });

  it('the module’s manifest wins when set, as on the AI Employee page', () => {
    expect(replaySource('https://stream.example.com/m.m3u8', 'https://zoom.us/rec/share/x')).toEqual({ kind: 'hls', src: 'https://stream.example.com/m.m3u8' });
    expect(replaySource('', 'https://zoom.us/rec/share/x')).toEqual({ kind: 'link', href: 'https://zoom.us/rec/share/x' });
    expect(replaySource('', 'https://cdn.example.com/a.mp4')).toEqual({ kind: 'file', src: 'https://cdn.example.com/a.mp4' });
    expect(replaySource('javascript:alert(1)', undefined)).toBeNull();
    expect(replaySource('', undefined)).toBeNull();
  });
});

describe('a course video block, classified (D-188)', () => {
  const url = (key: string) => `/api/files/course/${key}`;
  it('plays an uploaded mp4 from its same-origin address', () => {
    expect(videoBlockSource({ type: 'video', source: { upload: 'uploads/2026/12/aaaaaaaa-bbbb.mp4', name: 'a.mp4', size: 1, type: 'video/mp4' } }, url)).toEqual({
      kind: 'file',
      src: '/api/files/course/uploads/2026/12/aaaaaaaa-bbbb.mp4',
    });
  });
  it('plays an .m3u8 or .mp4 link inline, and opens any other page', () => {
    expect(videoBlockSource({ type: 'video', source: { url: 'https://cdn.example.com/w1.m3u8' } }, url)).toEqual({ kind: 'hls', src: 'https://cdn.example.com/w1.m3u8' });
    expect(videoBlockSource({ type: 'video', source: { url: 'https://cdn.example.com/w1.mp4' } }, url)).toEqual({ kind: 'file', src: 'https://cdn.example.com/w1.mp4' });
    expect(videoBlockSource({ type: 'video', source: { url: 'https://www.loom.com/share/abc' } }, url)).toEqual({ kind: 'link', href: 'https://www.loom.com/share/abc' });
    expect(videoBlockSource({ type: 'video', source: { url: 'javascript:alert(1)' } }, url)).toBeNull();
  });
});

describe('a session replay in the drawer (D-277)', () => {
  const KEY = 'uploads/2026/12/0f4c2a1e-1111-4222-8333-444455556666.mp4';
  it('plays a recording uploaded through Attach Replay from this site, by its relative route', () => {
    for (const url of [`https://lms.amplifiedimpact.io/api/files/course/${KEY}`, `http://localhost:4173/api/files/course/${KEY}?v=1`, `/api/files/course/${KEY}`])
      expect(sessionReplaySource(url)).toEqual({ kind: 'file', src: `/api/files/course/${KEY}` });
  });
  it('classifies any other link as the player does: a manifest or a file plays, a page opens in a new tab', () => {
    expect(sessionReplaySource('https://stream.example.com/r/week1.m3u8')).toEqual({ kind: 'hls', src: 'https://stream.example.com/r/week1.m3u8' });
    expect(sessionReplaySource('https://cdn.example.com/r/week1.mp4')).toEqual({ kind: 'file', src: 'https://cdn.example.com/r/week1.mp4' });
    expect(sessionReplaySource('https://us02web.zoom.us/rec/share/abc123')).toEqual({ kind: 'link', href: 'https://us02web.zoom.us/rec/share/abc123' });
  });
  it('is nothing without a link, or for a link that isn’t http(s)', () => {
    for (const url of [undefined, null, '', '   ', 'javascript:alert(1)', 'ftp://example.com/a.mp4']) expect(sessionReplaySource(url)).toBeNull();
  });
});
