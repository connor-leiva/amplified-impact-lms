// D-280 (spec § 6): each instrumented control records its event once per action, with what it names. `track` itself
// (the queue and its gate) is tested in `shell/learner/useLearnerEvents.test.ts`; here it is a spy.
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IcsEvent } from '@ai/core';

const track = vi.hoisted(() => vi.fn());
vi.mock('../../shell/learner/useLearnerEvents', () => ({ track }));

import { saveIcs } from './ics';
import { CalLinks } from './parts';
import { VideoView } from './Video';
import { Kit } from './lms-v3/Kit';
import { SessionPlayer } from './lms-v3/ReplayDrawer';
import type { WeekLabels, WeekProps } from './lms-v3/types';

const ev = (id: string): IcsEvent => ({ id, title: `Session ${id}`, start: Date.parse('2026-12-10T17:00:00Z'), end: Date.parse('2026-12-10T18:00:00Z') });

beforeEach(() => {
  track.mockClear();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

describe('calendar_add', () => {
  it('one .ics names its session; several are an Add All', () => {
    saveIcs([ev('s1')], 0);
    saveIcs([ev('s1'), ev('s2')], 0);
    saveIcs([], 0);
    expect(track.mock.calls).toEqual([
      ['calendar_add', { target: 's1', data: { how: 'ics' } }],
      ['calendar_add', { data: { how: 'all' } }],
    ]);
  });

  it('Google Calendar and Outlook each record once', () => {
    render(<CalLinks event={ev('s3')} />);
    fireEvent.click(screen.getByText('Google Calendar'));
    fireEvent.click(screen.getByText('Outlook'));
    expect(track.mock.calls).toEqual([
      ['calendar_add', { target: 's3', data: { how: 'google' } }],
      ['calendar_add', { target: 's3', data: { how: 'outlook' } }],
    ]);
  });
});

describe('transcript_open and transcript_copy', () => {
  it('records opening the transcript, not closing it, and a copy once', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('WEBVTT\n\n00:00.000 --> 00:02.000\nHello there\n', { status: 200 }));
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    const block = { type: 'video', id: 'vid1', title: 'Intro', source: { upload: 'u/vid1.mp4' }, transcript: { upload: 'u/vid1.vtt' } } as never;
    render(<VideoView block={block} />);
    fireEvent.click(screen.getByRole('button', { name: /Show Transcript/i }));
    expect(track.mock.calls).toEqual([['transcript_open', { target: 'vid1' }]]);
    const copy = await screen.findByRole('button', { name: /Copy Transcript/i });
    await vi.waitFor(() => expect(copy).not.toBeDisabled());
    fireEvent.click(copy);
    await vi.waitFor(() => expect(track).toHaveBeenCalledTimes(2));
    expect(track.mock.calls[1]).toEqual(['transcript_copy', { target: 'vid1' }]);
    fireEvent.click(screen.getByRole('button', { name: /Hide Transcript/i }));
    expect(track).toHaveBeenCalledTimes(2);
  });
});

describe('kit_action', () => {
  it('records an open and a copy, once each, with the row', () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    const week = {
      n: 1,
      libraryHref: '#',
      supportEmail: 'help@example.test',
      note: null,
      kit: [
        {
          label: 'Files',
          rows: [
            { icon: 'file', title: 'Report Template', meta: 'Step 2', href: '/files/report' },
            { icon: 'book', title: 'Map Your Spend Skill', meta: '', acts: [{ icon: 'copy', label: 'Copy Prompt', copyText: 'Prompt' }, { icon: 'down', label: 'Download', act: 'download', onClick: vi.fn() }] },
          ],
        },
      ],
    } as unknown as WeekProps;
    const labels = new Proxy({}, { get: (_t, k) => String(k) }) as WeekLabels;
    render(<Kit week={week} labels={labels} />);
    fireEvent.click(screen.getByText('Report Template'));
    fireEvent.click(document.querySelector('button[data-act="copy"]')!);
    fireEvent.click(document.querySelector('button[data-act="download"]')!);
    expect(track.mock.calls).toEqual([
      ['kit_action', { target: 'Report Template', data: { act: 'open' } }],
      ['kit_action', { target: 'Map Your Spend Skill', data: { act: 'copy' } }],
      ['kit_action', { target: 'Map Your Spend Skill', data: { act: 'open' } }],
    ]);
  });
});

describe('replay_play', () => {
  it('records the first play of an open drawer once, not each resume', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const { container } = render(<SessionPlayer sessionId="sess9" title="Live Build" source={{ kind: 'file', src: '/r.mp4' }} active />);
    const media = container.querySelector('video')!;
    fireEvent.play(media);
    fireEvent.pause(media);
    fireEvent.play(media);
    expect(track.mock.calls).toEqual([['replay_play', { target: 'sess9' }]]);
  });
});
