import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticeBanner, NoticeBell, Notices } from './Notices';

beforeEach(() => {
  vi.stubEnv('VITE_DATA_SOURCE', 'fixture');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function frame(search = '') {
  return render(
    <MemoryRouter initialEntries={[`/learn${search}`]}>
      <Notices>
        <NoticeBell place="bar" />
        <NoticeBanner />
      </Notices>
    </MemoryRouter>,
  );
}

describe('the learner notification bell (D-293)', () => {
  it('shows an empty panel, and no banner, when nothing is published', () => {
    frame();
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.getByText('No notifications yet.')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('the fixture review sample is unread, can be marked read, and is not shown without the param', () => {
    frame();
    expect(screen.queryByText('Add Your Mobile Number')).toBeNull();
  });

  it('opens the sample, shows Connor and the account link, and marking read sticks in the panel', () => {
    frame('?review=notices');
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Add Your Mobile Number');
    expect(screen.getByRole('status')).toHaveTextContent('Connor Leiva');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toHaveTextContent('Unread');
    expect(screen.getByRole('link', { name: 'Add My Number' })).toHaveAttribute('href', '/learn/account');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as Read' }));
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toHaveTextContent('Read');
    expect(screen.queryByRole('button', { name: 'Mark as Read' })).toBeNull();
  });

  it('does not fetch in fixture mode', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    frame('?review=notices');
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
