// D-283 (spec § 12.7): a learner's timeline, as the Insights drawer and the person page show it. The API is mocked (its
// rows built by `timelineRows`, as the route builds them): days newest first with MT / CT stamps, the chips, Load Older
// asking for the next page with `before`, the empty state and a failed read's Retry.
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { seed } from '@ai/core';
import { insightsModel } from '@ai/core/cohort-insights';
import type { Db } from '@ai/core';
import { timelineRows } from '@ai/core/cohort-insights-timeline';
import type { InsightsTimeline, TimelineSources } from '@ai/core/cohort-insights-timeline';

const NOW = Date.parse('2026-12-08T16:00:00Z');
const state: { db: Db } = { db: seed('live') };
vi.mock('../../../../data/hooks', () => ({ useDb: () => state.db, useNow: () => NOW }));
const { LearnerTimeline } = await import('./LearnerTimeline');

const T = (s: string) => Date.parse(`${s}-07:00`);
const src = (n = 3): TimelineSources => ({
  events: [
    ...Array.from({ length: n }, (_, i) => ({ at: T('2026-12-07T09:00:00') - i * 60_000, name: 'tour_open' as const, moduleId: null, stepId: null, target: null, data: null })),
    { at: T('2026-12-08T08:00:00'), name: 'path_switch', moduleId: null, stepId: null, target: null, data: { to: 'chatgpt' } },
  ],
  time: [],
  watch: [],
  checks: [],
  turnIns: [],
  signIns: [],
  lastSignIn: null,
});

function show(answer: (url: string) => Promise<Response>) {
  const fetchMock = vi.fn((url: string) => answer(url));
  vi.stubGlobal('fetch', fetchMock);
  state.db = seed('live');
  const m = insightsModel({ db: state.db, cohortId: 'dec26', now: NOW, range: '7d', showTest: true, data: null });
  const l = m.learners.find((x) => x.id === 'u_alex')!;
  render(
    <MemoryRouter>
      <LearnerTimeline m={m} l={l} />
    </MemoryRouter>,
  );
  return { fetchMock, user: userEvent.setup() };
}

const json = (body: InsightsTimeline) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
const page = (s: TimelineSources) => (url: string) => {
  const before = new URL(url, 'http://x').searchParams.get('before');
  return json(timelineRows('u_alex', s, before ? Number(before) : Number.POSITIVE_INFINITY));
};

afterEach(() => vi.unstubAllGlobals());

describe('LearnerTimeline (D-283)', () => {
  it('reads the learner’s timeline and draws it by program day, newest first, each item stamped MT / CT', async () => {
    const { fetchMock } = show(page(src()));
    expect(await screen.findByText('Tuesday, December 8')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/console/insights/user/u_alex/timeline');
    const days = screen.getAllByText(/^(Monday|Tuesday), December \d$/).map((d) => d.textContent);
    expect(days).toEqual(['Tuesday, December 8', 'Monday, December 7']);
    expect(screen.getByText('Switched To ChatGPT Path')).toBeInTheDocument();
    expect(screen.getAllByText('Opened LMS Tour')).toHaveLength(3);
    expect(document.body.textContent).toMatch(/Dec 8, 8:00 AM MT \/ 9:00 AM CT/);
    expect(screen.queryByRole('button', { name: 'Load Older' })).toBeNull();
  });

  it('filters by the chips, and says so when nothing matches, with Clear Filters', async () => {
    const { user } = show(page(src()));
    await screen.findByText('Tuesday, December 8');
    const chips = screen.getByRole('group', { name: 'Kind' });
    await user.click(within(chips).getByRole('button', { name: 'Clicks' }));
    expect(within(chips).getByRole('button', { name: 'Clicks' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Opened LMS Tour')).toHaveLength(3);
    await user.click(within(chips).getByRole('button', { name: 'Clicks' }));
    await user.click(within(chips).getByRole('button', { name: 'Watching' }));
    expect(screen.getByText('Nothing matches these filters.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('Switched To ChatGPT Path')).toBeInTheDocument();
  });

  it('pages by 100: Load Older asks for the rows before the last one shown', async () => {
    const { fetchMock, user } = show(page(src(120)));
    await screen.findByText('Tuesday, December 8');
    expect(screen.getAllByText('Opened LMS Tour')).toHaveLength(99);
    await user.click(screen.getByRole('button', { name: 'Load Older' }));
    expect(fetchMock.mock.calls[1]![0]).toMatch(/\/timeline\?before=\d+$/);
    expect(await screen.findAllByText('Opened LMS Tour')).toHaveLength(120);
    expect(screen.queryByRole('button', { name: 'Load Older' })).toBeNull();
  });

  it('shows the empty state when nothing is recorded, and Retry after a failed read', async () => {
    let fail = true;
    const { user } = show((url) => (fail ? Promise.resolve(new Response('', { status: 500 })) : page({ ...src(0), events: [] })(url)));
    const retry = await screen.findByRole('button', { name: /Retry|Try again/ });
    fail = false;
    await user.click(retry);
    expect(await screen.findByText('No activity yet. Nothing has been recorded for this person.')).toBeInTheDocument();
  });
});
