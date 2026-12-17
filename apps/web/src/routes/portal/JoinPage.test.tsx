import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Db } from '@ai/core';
import { seed, sessionJoinCode } from '@ai/core';

const db: Db = seed('live');
const now = Date.parse('2026-12-09T10:00:00-06:00');

vi.mock('../../data/hooks', () => ({
  useDb: () => db,
  useViewer: () => ({ actor: { kind: 'learner', userId: 'u_jamie' }, role: 'agent' }),
  useNow: () => now,
}));

vi.stubEnv('VITE_DATA_SOURCE', 'fixture');
const { Component, joinOpenHref } = await import('./JoinPage');

function show(code: string) {
  render(
    <MemoryRouter initialEntries={[`/j/${code}`]}>
      <Routes>
        <Route path="/j/:code" element={<Component />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('join page', () => {
  it('holds a roster learner before Join opens, and does not print the Zoom URL', () => {
    const session = db.sessions.find((s) => s.id === 'dec26-s3')!;
    show(sessionJoinCode(session.id));
    expect(screen.getByRole('heading', { name: 'Join Opens Soon' })).toBeVisible();
    expect(screen.getByText(session.title)).toBeVisible();
    expect(screen.getByText(/Join opens in/)).toBeVisible();
    expect(screen.getByText(/MT/)).toBeVisible();
    expect(screen.getByText(/CT/)).toBeVisible();
    expect(document.body.textContent).not.toContain('zoom.us');
    expect(document.body.textContent).not.toContain(session.zoom);
  });

  it('refuses a learner who is not in that cohort, with no Zoom URL', () => {
    const session = db.sessions.find((s) => s.id === 'feb27-s1')!;
    show(sessionJoinCode(session.id));
    expect(screen.getByRole('heading', { name: 'For Cohort Learners' })).toBeVisible();
    expect(screen.getByText('This session is for learners in its cohort.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Sessions' })).toHaveAttribute('href', '/sessions');
    expect(document.body.textContent).not.toContain('zoom.us');
    expect(document.body.textContent).not.toContain(session.zoom);
  });

  it('opens the meeting once Join is open, and stays put in the fixture preview', () => {
    const code = '788gd68g';
    const wait = { state: 'wait' as const, title: 'The Living Database', start: 1, opensAt: 100 };
    expect(joinOpenHref(code, wait, 99, false)).toBeNull();
    expect(joinOpenHref(code, wait, 100, false)).toBe(`/j/${code}?c=1`);
    expect(joinOpenHref(code, { state: 'go' }, 0, false)).toBe(`/j/${code}?c=1`);
    expect(joinOpenHref(code, { state: 'denied', title: 'The Living Database' }, 0, false)).toBeNull();
    expect(joinOpenHref(code, { state: 'missing' }, 0, false)).toBeNull();
    expect(joinOpenHref(code, wait, 100, true)).toBeNull();
  });
});
