import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SMS_OPTIN } from '@ai/core/sms-consent';
import { setViewerZone } from '@ai/core';
import type { Db } from '@ai/core';
import type { Viewer } from '../../data/repository';
import type { AccountRead, SmsRead } from './Account.vm';
import type { CourseLoad } from './data';
import type * as DataModule from './data';
import type * as AccountDataModule from './accountData';
import { asBilling, asPassword, asSms, fetchAccount } from './accountData';
import { learnerRoutes } from './routes';
import { accountRead, accountState } from './test/account-fixture';
import type { LearnState } from './test/fixture';
import { PRELOAD_TIMEOUT, preloadLearnerRoutes } from './test/preload';

// D-178: the learner Account page, rendered for real through its route and the learner shell; only the
// data hooks, `GET /api/course` and the page's two reads are stood in for.

const state: { db: Db; viewer: Viewer; now: number; course: CourseLoad; read: AccountRead } = {
  db: accountState().db,
  viewer: accountState().viewer,
  now: accountState().now,
  course: { kind: 'ready', payload: accountState().payload },
  read: accountRead(),
};

vi.mock('../../data/hooks', () => ({
  useDb: () => state.db,
  useViewer: () => state.viewer,
  useNow: () => state.now,
  useMutate: () => vi.fn(async () => ({})),
}));
vi.mock('./data', async (importOriginal) => ({
  ...(await importOriginal<typeof DataModule>()),
  useCourse: () => state.course,
}));
vi.mock('./accountData', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountDataModule>()),
  useAccount: () => state.read,
}));

function use(st: LearnState, read: AccountRead = accountRead()) {
  state.db = st.db;
  state.viewer = st.viewer;
  state.now = st.now;
  state.course = { kind: 'ready', payload: st.payload };
  state.read = read;
}

function setWidth(w: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  window.dispatchEvent(new Event('resize'));
}

function at(path: string) {
  const router = createMemoryRouter([...learnerRoutes(true), { path: '/', element: <p>the portal</p> }, { path: '/account', element: <p>the password page</p> }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

// Every lazy route chunk loaded once, so no first render races its import (E-16).
beforeAll(preloadLearnerRoutes, PRELOAD_TIMEOUT);

beforeEach(() => {
  setViewerZone('America/Denver');
  setWidth(1440);
  use(accountState());
  delete document.body.dataset.appReady;
});
afterEach(() => {
  setViewerZone(null);
  delete document.body.dataset.appReady;
});

describe('the Account page (D-178)', () => {
  it('one h1, the plan card with Manage billing, and the seats', async () => {
    at('/learn/account');
    expect(await screen.findByRole('heading', { level: 1, name: 'Account' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('Your plan, your profile and your receipts.')).toBeInTheDocument();
    const plan = screen.getByRole('region', { name: 'Amplified AI Accelerator' });
    expect(plan).toHaveTextContent('December 2026 cohort · Live Dec 2 to Feb 4 · Included through Tue, May 4, 2027');
    expect(within(plan).getByRole('link', { name: 'Manage billing' })).toHaveAttribute('href', '/api/billing/portal');
    expect(plan).toHaveTextContent('1of 2 in use');
    expect(plan).toHaveTextContent('AI Implementer invite sent Nov 16, not accepted yet');
    // No money, receipts or card: those stay in Stripe's portal, behind Manage billing.
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Receipts' })).toBeNull();
    // No time-zone picker, and with no SMS read (D-285) no Save: nothing else on the profile is written here.
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
  });

  it('shows the waiting invite but no Resend invite, since nothing would be sent (D-178)', async () => {
    at('/learn/account');
    expect(await screen.findByText('AI Implementer invite sent Nov 16, not accepted yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resend invite' })).toBeNull();
  });

  it('the profile reads only, and Change password goes to the password page', async () => {
    const router = at('/learn/account');
    const name = await screen.findByLabelText('Full name');
    expect(name).toHaveValue('Dana Ross');
    expect(name).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Email')).toHaveValue('dana@example.com');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('You sign in with this.');
    expect(screen.getByLabelText('Role')).toHaveValue('Team owner');
    expect(screen.getByText('Last changed Nov 12, 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Change password' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/account'));
  });

  it('what is included, as a list', async () => {
    at('/learn/account');
    const inc = await screen.findByRole('region', { name: 'What’s included' });
    expect(within(inc).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '8 live builds, 90 minutes each',
      '10 office hours, 60 minutes each',
      'All 53 skills, owner and agent',
      'New skills and office hours through May 4, 2027',
    ]);
  });

  it('with no reads (the fixture build), only the profile from the snapshot', async () => {
    use(accountState(), { billing: null, password: null });
    at('/learn/account');
    await screen.findByRole('heading', { level: 1, name: 'Account' });
    expect(screen.queryByRole('link', { name: 'Manage billing' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Change password' })).toBeNull();
    expect(screen.getByLabelText('Full name')).toHaveValue('Dana Ross');
  });

  it('D-286: the owner’s or staff’s learner view says the page is for learners, with no empty profile boxes', async () => {
    const st = accountState();
    use({ ...st, viewer: { ...st.viewer, actor: { kind: 'staff', staffId: 'st_owner' } } as Viewer });
    at('/learn/account');
    expect(await screen.findByRole('heading', { level: 1, name: 'Account' })).toBeInTheDocument();
    expect(screen.getByText('Your account page is for learners. Sign in as a learner to see a plan and a profile.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Full name')).toBeNull();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('on a phone, the same page inside the shell’s phone frame', async () => {
    setWidth(390);
    at('/learn/account');
    expect(await screen.findByRole('heading', { level: 1, name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeInTheDocument();
  });

  it('the account menu’s Account goes here', async () => {
    const router = at('/learn');
    await screen.findByRole('heading', { level: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Account' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/learn/account'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Account' })).toBeInTheDocument();
  });

  it('flag off: /learn/account redirects to /', async () => {
    const router = createMemoryRouter([...learnerRoutes(false), { path: '/', element: <p>the portal</p> }], { initialEntries: ['/learn/account'] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText('the portal')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});

// D-285, D-288: the SMS opt-in below the profile's fields, drawn only when `GET /api/me/sms` answers (a learner).
const NO_SMS: SmsRead = { phone: null, consent: false, consentAt: null, optedOutAt: null, marketing: false, marketingAt: null, marketingOptedOutAt: null, version: 'sms-optin-v2' };
const OPTED_IN: SmsRead = { ...NO_SMS, phone: '+18015550134', consent: true, consentAt: Date.parse('2026-12-05T17:00:00Z') };
const withSms = (sms: SmsRead): AccountRead => ({ ...accountRead(), sms });
const smsForm = () => document.querySelector<HTMLElement>('form[data-sms-optin]')!;
const smsCalls = (m: ReturnType<typeof vi.fn>) => m.mock.calls.filter((c) => String((c as unknown[])[0]) === '/api/me/sms') as unknown as [string, RequestInit][];
const programBox = () => screen.getByRole('checkbox', { name: SMS_OPTIN.program });
const marketingBox = () => screen.getByRole('checkbox', { name: SMS_OPTIN.marketing });

describe('the SMS opt-in (D-285, D-288)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('an optional number and two separate boxes, reminders first, unchecked by default, with Connor’s words and both links', async () => {
    use(accountState(), withSms(NO_SMS));
    at('/learn/account');
    const phone = await screen.findByLabelText('Mobile number (optional)');
    expect(phone).toHaveValue('');
    expect(phone).not.toHaveAttribute('readonly');
    expect(phone).not.toBeRequired();
    expect(phone).toHaveAttribute('type', 'tel');
    // Two boxes on the form and on the page, in this order: never one box for both kinds.
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toHaveAccessibleName(SMS_OPTIN.program);
    expect(boxes[1]).toHaveAccessibleName(SMS_OPTIN.marketing);
    for (const box of boxes) {
      expect(box).not.toBeChecked();
      expect(box).not.toBeRequired();
    }
    const links = within(smsForm()).getAllByRole('link');
    // The line under both boxes, outside either label: its links never tick a box.
    expect(links[0]!.closest('p')?.textContent).toBe('See our Privacy Policy and Terms.');
    expect(links[0]!.closest('label')).toBeNull();
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Privacy Policy', 'https://www.amplifiedimpact.io/privacy'],
      ['Terms', 'https://www.amplifiedimpact.io/terms'],
    ]);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    // The rest of the profile still reads only.
    expect(screen.getByLabelText('Full name')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
  });

  it('either box counts only with a number: checked with none is refused against the field, and nothing is sent', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    use(accountState(), withSms(NO_SMS));
    at('/learn/account');
    await screen.findByLabelText('Mobile number (optional)');
    fireEvent.click(marketingBox());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const phone = screen.getByLabelText('Mobile number (optional)');
    expect(phone).toHaveAccessibleDescription('Add your mobile number to get texts.');
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(phone, { target: { value: '555-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(phone).toHaveAccessibleDescription('Enter a valid mobile number.');
    expect(fetchMock.mock.calls.filter((c) => String((c as unknown[])[0]).includes('/api/me/sms'))).toEqual([]);
  });

  it('a number with no box ticked saves: neither box is ever required', async () => {
    const fetchMock = vi.fn(async (url: string) => (url === '/api/me/sms' ? new Response(JSON.stringify({ ...NO_SMS, phone: '+18015550134' })) : new Response('{}', { status: 404 })));
    vi.stubGlobal('fetch', fetchMock);
    use(accountState(), withSms(NO_SMS));
    at('/learn/account');
    fireEvent.change(await screen.findByLabelText('Mobile number (optional)'), { target: { value: '801-555-0134' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(smsForm()).getByRole('status')).toHaveTextContent('Saved.'));
    expect(JSON.parse(String(smsCalls(fetchMock)[0]![1].body))).toMatchObject({ phone: '801-555-0134', consent: false, marketing: false });
  });

  it('opting in to box 1 sends the number, each box, the words’ version and this page, then says so', async () => {
    const fetchMock = vi.fn(async (url: string) => (url === '/api/me/sms' ? new Response(JSON.stringify(OPTED_IN)) : new Response('{}', { status: 404 })));
    vi.stubGlobal('fetch', fetchMock);
    use(accountState(), withSms(NO_SMS));
    at('/learn/account');
    fireEvent.change(await screen.findByLabelText('Mobile number (optional)'), { target: { value: '801-555-0134' } });
    fireEvent.click(programBox());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(within(smsForm()).getByRole('status')).toHaveTextContent(
        'Saved. You’re opted in to reminders and updates at (801) 555-0134 since Dec 5, 2026. Reply STOP to any text to opt out.',
      ),
    );
    expect(smsCalls(fetchMock)).toHaveLength(1);
    const [, init] = smsCalls(fetchMock)[0]!;
    expect(init).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(String(init.body))).toEqual({ phone: '801-555-0134', consent: true, marketing: false, version: 'sms-optin-v2', sourceUrl: window.location.href });
    expect(screen.getByLabelText('Mobile number (optional)')).toHaveValue('(801) 555-0134');
    expect(programBox()).toBeChecked();
    expect(marketingBox()).not.toBeChecked();
  });

  it('box 2 alone is sent as box 2 alone', async () => {
    const both: SmsRead = { ...NO_SMS, phone: '+18015550134', marketing: true, marketingAt: Date.parse('2026-12-05T17:00:00Z') };
    const fetchMock = vi.fn(async (url: string) => (url === '/api/me/sms' ? new Response(JSON.stringify(both)) : new Response('{}', { status: 404 })));
    vi.stubGlobal('fetch', fetchMock);
    use(accountState(), withSms(NO_SMS));
    at('/learn/account');
    fireEvent.change(await screen.findByLabelText('Mobile number (optional)'), { target: { value: '801-555-0134' } });
    fireEvent.click(marketingBox());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(smsForm()).getByRole('status')).toHaveTextContent('Saved. You’re opted in to offers and promotions at (801) 555-0134 since Dec 5, 2026.'));
    expect(JSON.parse(String(smsCalls(fetchMock)[0]![1].body))).toMatchObject({ consent: false, marketing: true });
    expect(programBox()).not.toBeChecked();
    expect(marketingBox()).toBeChecked();
  });

  it('opted in: box 1 is checked and the line says since when; unchecking it and saving opts out', async () => {
    const out: SmsRead = { ...OPTED_IN, consent: false, optedOutAt: Date.parse('2026-12-06T17:00:00Z') };
    const fetchMock = vi.fn(async (url: string) => (url === '/api/me/sms' ? new Response(JSON.stringify(out)) : new Response('{}', { status: 404 })));
    vi.stubGlobal('fetch', fetchMock);
    use(accountState(), withSms(OPTED_IN));
    at('/learn/account');
    await screen.findByLabelText('Mobile number (optional)');
    expect(programBox()).toBeChecked();
    expect(marketingBox()).not.toBeChecked();
    expect(within(smsForm()).getByRole('status')).toHaveTextContent('You’re opted in to reminders and updates at (801) 555-0134 since Dec 5, 2026.');
    fireEvent.click(programBox());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved. You’re opted out of reminders and updates since Dec 6, 2026.')).toBeInTheDocument();
    expect(JSON.parse(String(smsCalls(fetchMock)[0]![1].body))).toMatchObject({ consent: false, marketing: false });
    expect(programBox()).not.toBeChecked();
  });

  it('a refusal from the server is said, and the boxes keep what the learner chose', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/me/sms' ? new Response(JSON.stringify({ error: 'This page is out of date. Reload it and try again.', field: 'consent' }), { status: 422 }) : new Response('{}', { status: 404 }),
      ),
    );
    use(accountState(), withSms(NO_SMS));
    at('/learn/account');
    fireEvent.change(await screen.findByLabelText('Mobile number (optional)'), { target: { value: '8015550134' } });
    fireEvent.click(programBox());
    fireEvent.click(marketingBox());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(smsForm()).getByRole('alert')).toHaveTextContent('This page is out of date. Reload it and try again.'));
    expect(programBox()).toBeChecked();
    expect(marketingBox()).toBeChecked();
  });
});

describe('the reads (D-178)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps only the fields the page uses, and treats anything else as no answer', () => {
    expect(asBilling({ skills: [{ sets: 'agent', state: 'open', title: 'x' }], plans: [{ kind: 'cohort', status: 'active', paidThrough: 5, extra: 1 }], accessGroups: [{ id: 'g', name: 'G', skills: 3 }] })).toEqual({
      plans: [{ kind: 'cohort', status: 'active', paidThrough: 5 }],
      accessGroups: [{ id: 'g', name: 'G' }],
      skills: [{ sets: 'agent', state: 'open' }],
    });
    expect(asBilling(null)).toBeNull();
    expect(asBilling('<!doctype html>')).toBeNull();
    expect(asPassword({ hasPassword: true, changedAt: 7 })).toEqual({ hasPassword: true, changedAt: 7 });
    expect(asPassword({ hasPassword: false })).toEqual({ hasPassword: false, changedAt: null });
    expect(asPassword({})).toBeNull();
    expect(asSms({ phone: '+18015550134', consent: true, consentAt: 5, optedOutAt: null, marketing: true, marketingAt: 6, marketingOptedOutAt: null, version: 'sms-optin-v2', extra: 1 })).toEqual({
      phone: '+18015550134',
      consent: true,
      consentAt: 5,
      optedOutAt: null,
      marketing: true,
      marketingAt: 6,
      marketingOptedOutAt: null,
      version: 'sms-optin-v2',
    });
    // D-288: an answer from before the split reads as box 2 unticked.
    expect(asSms({ phone: '+18015550134', consent: true, consentAt: 5, optedOutAt: null, version: 'sms-optin-v1' })).toMatchObject({ consent: true, marketing: false, marketingAt: null, marketingOptedOutAt: null });
    expect(asSms({ error: 'Texts are for learners.' })).toBeNull();
  });

  it('reads /api/skills, /api/auth/password and /api/me/sms with the session, and nothing else', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === '/api/skills' ? new Response(JSON.stringify({ skills: [], plans: [] })) : new Response('{"error":"no"}', { status: 401 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchAccount()).toEqual({ billing: { plans: [], accessGroups: [], skills: [] }, password: null, sms: null });
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/auth/password', '/api/me/sms', '/api/skills']);
    for (const call of fetchMock.mock.calls) expect((call as unknown[])[1]).toMatchObject({ credentials: 'include' });
  });

  it('no API (the fixture build): neither read answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200 })));
    expect(await fetchAccount()).toEqual({ billing: null, password: null, sms: null });
  });
});
