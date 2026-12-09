import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LearnerNotice } from '@ai/core';
import { NoticeBanner, NoticeBell, Notices } from './Notices';
import type { NextBuild, NoticeSession } from './notices.vm';

const NOW = Date.parse('2026-12-10T20:00:00Z');
const width = (px: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, value: px });

beforeEach(() => {
  vi.stubEnv('VITE_DATA_SOURCE', 'fixture');
  width(1280);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.style.overflow = '';
  document.documentElement.style.overflow = '';
});

function frame(search = '', nextBuild: NextBuild | null = null, place: 'bar' | 'brand' = 'bar', sessions?: NoticeSession[]) {
  return render(
    <MemoryRouter initialEntries={[`/learn${search}`]}>
      <Notices now={NOW} nextBuild={nextBuild} sessions={sessions}>
        <NoticeBell place={place} />
        <NoticeBanner />
      </Notices>
    </MemoryRouter>,
  );
}

const bell = () => screen.getByRole('button', { name: /^Notifications, / });
const panel = () => screen.getByRole('dialog', { name: 'Notifications' });
const row = (title: RegExp) => within(panel()).getByRole('button', { name: title });
const openPanel = () => fireEvent.click(bell());

describe('the bell (D-293, D-294)', () => {
  it('announces the count, shows it as a badge, and has no badge at zero', () => {
    const { unmount } = frame();
    expect(bell()).toHaveAccessibleName('Notifications, no unread');
    expect(bell()).toHaveAttribute('aria-expanded', 'false');
    expect(bell()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(document.querySelector('.sh-count')).toBeNull();
    unmount();
    frame('?review=notices-list');
    expect(bell()).toHaveAccessibleName('Notifications, 2 unread');
    expect(document.querySelector('.sh-count')).toHaveTextContent('2');
  });

  it('Escape closes the panel and returns focus to the bell', () => {
    frame('?review=notices');
    openPanel();
    expect(bell()).toHaveAttribute('aria-expanded', 'true');
    expect(panel()).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull();
    expect(bell()).toHaveAttribute('aria-expanded', 'false');
    expect(bell()).toHaveFocus();
  });

  it('the close button closes it and returns focus to the bell, and a press outside closes it', () => {
    frame('?review=notices');
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Close Notifications' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bell()).toHaveFocus();
    openPanel();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the panel leaves the page once its 180ms fade is over', () => {
    vi.useFakeTimers();
    frame('?review=notices');
    openPanel();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.np')).toHaveAttribute('data-state', 'closing');
    act(() => void vi.advanceTimersByTime(200));
    expect(document.querySelector('.np')).toBeNull();
  });
});

describe('the list (D-294)', () => {
  it('shows nothing without the review param, and does not fetch in fixture mode', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    frame();
    expect(screen.queryByText('Add Your Mobile Number')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('groups rows by day, with the sender, the unread word and the count chip', () => {
    frame('?review=notices-list');
    openPanel();
    const headings = within(panel()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Today', 'Earlier']);
    expect(within(panel()).getAllByRole('listitem')).toHaveLength(4);
    expect(within(panel()).getByText('2 Unread')).toBeInTheDocument();
    // Unread is said, not only drawn: the row's name starts with the word.
    expect(row(/Add Your Mobile Number/)).toHaveAccessibleName(/^Unread\. Connor Leiva/);
    expect(row(/Last Week’s Replay Is Up/)).not.toHaveAccessibleName(/Unread/);
    expect(row(/Last Week’s Replay Is Up/).closest('li')).not.toHaveAttribute('data-unread');
  });

  it('a row expands in place, is marked read on open, prints the full date, and collapses again', () => {
    frame('?review=notices-list');
    openPanel();
    const toggle = row(/Add Your Mobile Number/);
    const li = toggle.closest('li')!;
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(li).toHaveAttribute('data-unread', 'true');
    expect(within(li).queryByRole('button', { name: 'Mark as Unread' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(li).toHaveAttribute('data-open', 'true');
    expect(li).not.toHaveAttribute('data-unread');
    expect(toggle).not.toHaveAccessibleName(/Unread/);
    expect(li.querySelector('.nt-abs')).toHaveTextContent(/Sent .*Dec 10 · .*MT|Sent .*Dec 10/);
    expect(bell()).toHaveAccessibleName('Notifications, 1 unread');
    expect(within(panel()).getByText('1 Unread')).toBeInTheDocument();
    expect(within(li).getByRole('link', { name: 'Add My Number' })).toHaveAttribute('href', '/learn/account');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(li).not.toHaveAttribute('data-open');
    // Closing does not make it unread again, and the row has not moved.
    expect(li).not.toHaveAttribute('data-unread');
    expect(within(panel()).getAllByRole('listitem')[0]).toBe(li);
  });

  it('only one row is open at a time', () => {
    frame('?review=notices-list');
    openPanel();
    fireEvent.click(row(/Add Your Mobile Number/));
    fireEvent.click(row(/Last Week’s Replay Is Up/));
    expect(row(/Add Your Mobile Number/)).toHaveAttribute('aria-expanded', 'false');
    expect(row(/Last Week’s Replay Is Up/)).toHaveAttribute('aria-expanded', 'true');
  });

  it('Mark as Unread puts it back, closes the row, keeps focus on it and says so', () => {
    frame('?review=notices-list');
    openPanel();
    const toggle = row(/Add Your Mobile Number/);
    fireEvent.click(toggle);
    const unread = within(toggle.closest('li')!).getByRole('button', { name: 'Mark as Unread' });
    unread.focus();
    fireEvent.click(unread);
    expect(toggle.closest('li')).toHaveAttribute('data-unread', 'true');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
    expect(bell()).toHaveAccessibleName('Notifications, 2 unread');
    expect(panel().querySelector('[aria-live="polite"]')).toHaveTextContent('Marked as unread');
  });

  it('Mark All as Read reads every row, clears the badge and the chip, and then is disabled', () => {
    frame('?review=notices-list');
    openPanel();
    const all = within(panel()).getByRole('button', { name: 'Mark All as Read' });
    expect(all).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(all);
    expect(panel().querySelectorAll('[data-unread]')).toHaveLength(0);
    expect(within(panel()).queryByText(/\d Unread/)).toBeNull();
    expect(bell()).toHaveAccessibleName('Notifications, no unread');
    expect(document.querySelector('.sh-count')).toBeNull();
    expect(all).toHaveAttribute('aria-disabled', 'true');
    expect(panel().querySelector('[aria-live="polite"]')).toHaveTextContent('All notifications marked as read');
    // Read rows stay where they were.
    expect(within(panel()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Today', 'Earlier']);
  });

  it('following a row’s link marks it read', () => {
    frame('?review=notices');
    openPanel();
    const link = within(panel()).getByRole('link', { name: 'Add My Number' });
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(bell()).toHaveAccessibleName('Notifications, no unread');
  });
});

describe('the empty state (D-294)', () => {
  it('says You’re All Caught Up, with no next build when there is none', () => {
    frame();
    openPanel();
    expect(within(panel()).getByRole('heading', { name: 'You’re All Caught Up' })).toBeInTheDocument();
    expect(within(panel()).queryByText('Next Live Build')).toBeNull();
    expect(within(panel()).queryByRole('button', { name: 'Mark All as Read' })).toBeNull();
  });

  it('shows the next live build and its Add to Calendar choices', () => {
    const next: NextBuild = {
      dow: 'Wed',
      day: '16',
      title: 'Numbers on the 5th',
      when: '12:00 PM MT / 1:00 PM CT',
      calendar: [{ icon: 'cal', label: 'Google Calendar', href: 'https://calendar.google.com/calendar/render?x=1' }],
    };
    frame('', next);
    openPanel();
    expect(within(panel()).getByText('Next Live Build')).toBeInTheDocument();
    expect(within(panel()).getByText('Numbers on the 5th')).toBeInTheDocument();
    expect(within(panel()).getByText('12:00 PM MT / 1:00 PM CT')).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('button', { name: /Add to Calendar/ }));
    expect(within(panel()).getByRole('link', { name: 'Google Calendar' })).toHaveAttribute('href', 'https://calendar.google.com/calendar/render?x=1');
  });
});

describe('the phone sheet (D-294)', () => {
  beforeEach(() => width(390));

  it('is a modal dialog with the sticky action row, and locks the page’s scroll while open', () => {
    frame('?review=notices-list', null, 'brand');
    openPanel();
    expect(panel()).toHaveAttribute('aria-modal', 'true');
    expect(panel()).toHaveAttribute('data-sheet', 'true');
    expect(within(panel()).getAllByRole('button', { name: 'Mark All as Read' })).toHaveLength(1);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Close Notifications' }));
    expect(document.body.style.overflow).toBe('');
    expect(document.documentElement.style.overflow).toBe('');
    expect(bell()).toHaveFocus();
  });

  it('traps focus: Tab from the last control goes to the first, Shift+Tab from the first to the last', () => {
    frame('?review=notices-list', null, 'brand');
    openPanel();
    const stops = [...panel().querySelectorAll<HTMLElement>('a[href],button')];
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    expect(panel()).toHaveFocus();
    // From the panel itself, Shift+Tab wraps to the last control.
    fireEvent.keyDown(panel(), { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    // In the middle, Tab is the browser's own.
    stops[1]!.focus();
    const mid = fireEvent.keyDown(stops[1]!, { key: 'Tab' });
    expect(mid).toBe(true);
    expect(stops[1]).toHaveFocus();
  });

  it('the desktop panel is not modal and does not trap focus or lock scroll', () => {
    width(1280);
    frame('?review=notices-list');
    openPanel();
    expect(panel()).toHaveAttribute('aria-modal', 'false');
    expect(document.body.style.overflow).toBe('');
    const stops = [...panel().querySelectorAll<HTMLElement>('a[href],button')];
    const last = stops[stops.length - 1]!;
    last.focus();
    expect(fireEvent.keyDown(last, { key: 'Tab' })).toBe(true);
    expect(last).toHaveFocus();
  });
});

describe('the banner (D-294)', () => {
  it('shows the newest unread item, and Dismiss hides it without marking it read', () => {
    frame('?review=notices');
    const banner = screen.getByRole('region', { name: 'Newest Notification' });
    expect(banner).toHaveTextContent('Connor Leiva');
    expect(banner).toHaveTextContent('Add Your Mobile Number');
    expect(within(banner).getByRole('link', { name: 'Add My Number' })).toHaveAttribute('href', '/learn/account');
    fireEvent.click(within(banner).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('region', { name: 'Newest Notification' })).toBeNull();
    expect(bell()).toHaveAccessibleName('Notifications, 1 unread');
  });

  it('reading the item in the drawer removes the banner', () => {
    frame('?review=notices');
    openPanel();
    fireEvent.click(row(/Add Your Mobile Number/));
    expect(screen.queryByRole('region', { name: 'Newest Notification' })).toBeNull();
  });
});

describe('http mode (D-293, D-294)', () => {
  const list: LearnerNotice[] = [
    { id: 'n1', title: 'Office Hours Moved', body: 'Friday is now Thursday.', senderName: 'Connor Leiva', ctaLabel: null, ctaHref: null, publishedAt: NOW - 3_600_000, read: false, bannerDismissed: true },
    { id: 'n2', title: 'Replay Is Up', body: 'Watch it.', senderName: 'Amplified AI Accelerator', ctaLabel: null, ctaHref: null, publishedAt: NOW - 7_200_000, read: false, bannerDismissed: true },
  ];
  const posts = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'POST').map((c) => c[0] as string);

  it('stores read on open, unread on Mark as Unread, and one read per unread row for Mark All as Read', async () => {
    vi.stubEnv('VITE_DATA_SOURCE', 'http');
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: true, json: async () => (init?.method === 'POST' ? {} : { notices: list }) }));
    vi.stubGlobal('fetch', fetchMock);
    frame('?review=notices-list');
    await waitFor(() => expect(bell()).toHaveAccessibleName('Notifications, 2 unread'));
    openPanel();
    // The review param is not data in http mode: the rows are the API's.
    expect(within(panel()).queryByText('Add Your Mobile Number')).toBeNull();
    fireEvent.click(row(/Office Hours Moved/));
    expect(posts(fetchMock)).toEqual(['/api/me/notices/n1/read']);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Mark as Unread' }));
    expect(posts(fetchMock)).toEqual(['/api/me/notices/n1/read', '/api/me/notices/n1/unread']);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Mark All as Read' }));
    expect(posts(fetchMock).slice(2).sort()).toEqual(['/api/me/notices/n1/read', '/api/me/notices/n2/read']);
  });

  it('puts a row back when the API refuses the change', async () => {
    vi.stubEnv('VITE_DATA_SOURCE', 'http');
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: init?.method !== 'POST', json: async () => ({ notices: list }) }));
    vi.stubGlobal('fetch', fetchMock);
    frame();
    await waitFor(() => expect(bell()).toHaveAccessibleName('Notifications, 2 unread'));
    openPanel();
    fireEvent.click(row(/Office Hours Moved/));
    await waitFor(() => expect(row(/Office Hours Moved/).closest('li')).toHaveAttribute('data-unread', 'true'));
    expect(bell()).toHaveAccessibleName('Notifications, 2 unread');
  });
});

describe('the follow-ups (D-295)', () => {
  const sessions: NoticeSession[] = [{ id: 's3', kind: 'build', title: 'Build Three', start: Date.parse('2026-12-16T19:00:00Z') }];
  const item = (title: RegExp) => row(title).closest('li')!;

  it('rows print short times and keep the full date in the tooltip and the open row', () => {
    frame('?review=notices-list');
    openPanel();
    expect([...panel().querySelectorAll('.nt-time')].map((t) => t.firstChild!.textContent)).toEqual(['2h ago', '5h ago', 'Yesterday', 'Dec 1']);
    const last = item(/Welcome to the Accelerator/);
    expect(last.querySelector('.nx-tip')).toHaveTextContent(/^Tue, Dec 1 · /);
    expect(last.querySelector('.nt-abs')).toHaveTextContent(/Sent\s*Tue, Dec 1 · /);
  });

  it('a replay notice draws the replay mark; the reminder keeps the live mark', () => {
    frame('?review=notices-list');
    openPanel();
    const mark = (title: RegExp) => item(title).querySelector('.nx-av-tile svg')!.innerHTML;
    expect(mark(/Replay Is Up/)).not.toBe(mark(/Live Build Is Wednesday/));
    expect(item(/Replay Is Up/).querySelector('a')).toHaveAttribute('href', expect.stringContaining('replay='));
    expect(item(/Add Your Mobile Number/).querySelector('.nx-av-tile')).toBeNull();
  });

  it('an opened live build reminder shows the build’s date tile, and no other row does', () => {
    frame('?review=notices-list', null, 'bar', sessions);
    openPanel();
    const tiles = [...panel().querySelectorAll('.nt-ev')];
    expect(tiles).toHaveLength(1);
    const reminder = item(/Live Build Is Wednesday/);
    expect(reminder).toContainElement(tiles[0] as HTMLElement);
    expect(tiles[0]!.querySelector('.nx-ev-dow')).toHaveTextContent('Wed');
    expect(tiles[0]!.querySelector('.nx-ev-day')).toHaveTextContent('16');
    expect(tiles[0]!.querySelector('.nx-ev-title')).toHaveTextContent('Build Three');
    expect(tiles[0]!.querySelector('.nx-ev-when')).toHaveTextContent(/:00 PM/);
  });

  it('a shell with no sessions shows no tile', () => {
    frame('?review=notices-list');
    openPanel();
    expect(panel().querySelector('.nt-ev')).toBeNull();
  });
});
