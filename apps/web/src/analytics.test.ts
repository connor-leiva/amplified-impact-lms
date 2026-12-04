import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clarityCall } from './kit/clarity';

// D-155: `public/analytics.js`, the one file that loads Google Analytics 4 and the Meta Pixel on the
// www marketing pages. Run here as the browser runs it, against jsdom: no third-party script is ever
// fetched (jsdom loads no external resource), so what it would send is read off the two queues the
// tags drain, `dataLayer` and `fbq.queue`.

const SOURCE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../public/analytics.js'), 'utf8');

type Win = Window & {
  dataLayer?: IArguments[];
  fbq?: { queue: IArguments[] };
  __aiAnalytics?: boolean;
  gtag?: unknown;
  _fbq?: unknown;
};
const win = window as Win;
const dom = (globalThis as unknown as { jsdom: { reconfigure(o: { url: string }): void } }).jsdom;

/**
 * Load the file as a page would, at this address. `consent` is the choice this browser already made
 * (D-279): `granted` by default, so the event tests below read as they did before the banner; `null`
 * is a first visit.
 */
function run(url = 'https://www.amplifiedimpact.io/offer', consent: 'granted' | 'denied' | null = 'granted'): void {
  dom.reconfigure({ url });
  if (consent) localStorage.setItem('ai-consent', consent);
  new Function(SOURCE)();
}
/** What was pushed to gtag, as plain arrays. */
const gtagCalls = () => (win.dataLayer ?? []).map((a) => Array.from(a));
const fbqCalls = () => (win.fbq?.queue ?? []).map((a) => Array.from(a));
const scripts = () => Array.from(document.head.querySelectorAll('script')).map((s) => s.getAttribute('src'));

/** A fresh page: no tags, no queues, nothing remembered but what the test keeps. */
function reset(): void {
  for (const k of ['__aiAnalytics', 'dataLayer', 'gtag', 'fbq', '_fbq'] as const) delete win[k];
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  for (const a of Array.from(document.body.attributes)) document.body.removeAttribute(a.name);
}

beforeEach(() => {
  reset();
  localStorage.clear();
});
afterEach(() => {
  reset();
  dom.reconfigure({ url: 'http://localhost:3000/' });
});

describe('analytics.js (D-155)', () => {
  it('loads both tags on www once accepted, and sends the page view: GA4 page_view (config) and Meta PageView, with automatic configuration off', () => {
    run();
    expect(scripts()).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TSQ5YB5BCP', 'https://connect.facebook.net/en_US/fbevents.js']);
    expect(gtagCalls()).toEqual([['js', expect.any(Date)], ['config', 'G-TSQ5YB5BCP']]);
    expect(fbqCalls()).toEqual([['set', 'autoConfig', false, '1835170747490806'], ['init', '1835170747490806'], ['track', 'PageView']]);
    // Loaded twice (a second tag): nothing doubles.
    new Function(SOURCE)();
    expect(scripts()).toHaveLength(2);
    expect(fbqCalls()).toHaveLength(3);
  });

  it('loads nothing on the learn host, or anywhere but www', () => {
    for (const url of ['https://learn.amplifiedimpact.io/offer', 'https://learn.amplifiedimpact.io/admin', 'https://amplifiedimpact.io/', 'http://localhost:4173/']) {
      reset();
      run(url);
      expect(scripts(), url).toEqual([]);
      expect(win.dataLayer, url).toBeUndefined();
      expect(win.fbq, url).toBeUndefined();
    }
  });

  it('sends begin_checkout and InitiateCheckout with the plan when a Buy button (a Stripe Payment Link) is clicked', () => {
    run();
    document.body.innerHTML =
      '<a id="buy" data-ai-cart="cohort-full" data-ai-item="Amplified AI Accelerator, Paid in Full" href="https://buy.stripe.com/test_full"><span>Reserve My Seat</span></a>' +
      '<a id="soldout" data-ai-cart="cohort-two-pay" data-ai-item="Amplified AI Accelerator, Two Payments" href="">Sold out</a>' +
      '<a id="other" href="https://buy.stripe.com/test_other">Not labelled</a>';
    // jsdom does not navigate; a page would leave for Stripe here.
    document.addEventListener('click', (e) => e.preventDefault());
    document.querySelector<HTMLElement>('#buy span')!.click();
    document.querySelector<HTMLElement>('#soldout')!.click();
    document.querySelector<HTMLElement>('#other')!.click();
    expect(gtagCalls().slice(2)).toEqual([['event', 'begin_checkout', { items: [{ item_id: 'cohort-full', item_name: 'Amplified AI Accelerator, Paid in Full', quantity: 1 }] }]]);
    expect(fbqCalls().slice(3)).toEqual([
      ['track', 'InitiateCheckout', { content_name: 'Amplified AI Accelerator, Paid in Full', content_ids: ['cohort-full'], content_type: 'product', num_items: 1 }],
    ]);
  });

  describe('the Clarity Call (D-161)', () => {
    /** The real card, as every page that carries it draws it. */
    const card = () => clarityCall('kit');
    const clarity = () => document.querySelector<HTMLAnchorElement>('[data-clarity-call] a')!;
    beforeEach(() => {
      // jsdom does not open the new tab; a browser would, and this page stays to send.
      document.addEventListener('click', (e) => e.preventDefault());
    });

    it('sends GA4 clarity_call_click and Meta’s custom ClarityCallClick, each with the page’s path, when its button is clicked', () => {
      run('https://www.amplifiedimpact.io/pricing?src=ig');
      document.body.innerHTML = card();
      expect(clarity().getAttribute('data-ai-event')).toBe('clarity_call_click');
      clarity().click();
      expect(gtagCalls().slice(2)).toEqual([['event', 'clarity_call_click', { page: '/pricing' }]]);
      expect(fbqCalls().slice(3)).toEqual([['trackCustom', 'ClarityCallClick', { page: '/pricing' }]]);
    });

    it('names the page it was clicked on: /forum is /forum, a skill page its own path', () => {
      for (const path of ['/', '/offer', '/forum', '/team-build', '/appointment-follow-up']) {
        reset();
        run(`https://www.amplifiedimpact.io${path}`);
        document.body.innerHTML = clarityCall(path === '/offer' || path === '/forum' ? 'offer' : path === '/appointment-follow-up' ? 'skill' : 'kit');
        clarity().click();
        expect(gtagCalls().filter((c) => c[1] === 'clarity_call_click'), path).toEqual([['event', 'clarity_call_click', { page: path }]]);
        expect(fbqCalls().filter((c) => c[0] === 'trackCustom'), path).toEqual([['trackCustom', 'ClarityCallClick', { page: path }]]);
      }
    });

    it('is no checkout: a Clarity Call click sends no begin_checkout, and a Buy click no Clarity Call', () => {
      run();
      document.body.innerHTML =
        card() + '<a id="buy" data-ai-cart="cohort-full" data-ai-item="Amplified AI Accelerator, Paid in Full" href="https://buy.stripe.com/test_full">Pay in full</a>';
      clarity().click();
      document.querySelector<HTMLElement>('#buy')!.click();
      expect(gtagCalls().slice(2).map((c) => c[1])).toEqual(['clarity_call_click', 'begin_checkout']);
      expect(fbqCalls().slice(3).map((c) => [c[0], c[1]])).toEqual([
        ['trackCustom', 'ClarityCallClick'],
        ['track', 'InitiateCheckout'],
      ]);
    });

    it('sends nothing for a name it does not know, for a plain link, or twice when the file is loaded twice', () => {
      run();
      document.body.innerHTML =
        card() + '<a id="unknown" data-ai-event="something_else" href="/x">?</a><a id="proto" data-ai-event="toString" href="/y">?</a><a id="plain" href="/z">?</a>';
      for (const id of ['unknown', 'proto', 'plain']) document.querySelector<HTMLElement>(`#${id}`)!.click();
      expect(gtagCalls()).toHaveLength(2);
      expect(fbqCalls()).toHaveLength(3);
      new Function(SOURCE)();
      clarity().click();
      expect(gtagCalls().filter((c) => c[1] === 'clarity_call_click')).toHaveLength(1);
      expect(fbqCalls().filter((c) => c[0] === 'trackCustom')).toHaveLength(1);
    });

    it('sends nothing off www: no tag, no queue', () => {
      run('https://learn.amplifiedimpact.io/offer');
      document.body.innerHTML = card();
      clarity().click();
      expect(win.dataLayer).toBeUndefined();
      expect(win.fbq).toBeUndefined();
    });
  });

  describe('/offer/welcome', () => {
    const confirmed =(id = 'cs_test_paid000000001', over: Record<string, string> = {}) => {
      const attrs: Record<string, string> = {
        'data-state': 'confirmed',
        'data-purchase-id': id,
        'data-purchase-value': '7500.00',
        'data-purchase-currency': 'USD',
        'data-purchase-item': 'cohort-full',
        'data-purchase-name': 'Amplified AI Accelerator, Paid in Full',
        ...over,
      };
      for (const [k, v] of Object.entries(attrs)) document.body.setAttribute(k, v);
    };
    const purchases = () => gtagCalls().filter((c) => c[1] === 'purchase');
    const metaPurchases = () => fbqCalls().filter((c) => c[1] === 'Purchase');
    /** A reload: a new page, the same browser storage. */
    const reload = (id?: string, over?: Record<string, string>) => {
      reset();
      confirmed(id, over);
      run('https://www.amplifiedimpact.io/offer/welcome?session_id=' + (id ?? 'cs_test_paid000000001'));
    };

    it('sends purchase and Purchase with the order’s value, currency and product, keyed by the Checkout Session', () => {
      reload();
      expect(purchases()).toEqual([
        [
          'event',
          'purchase',
          {
            transaction_id: 'cs_test_paid000000001',
            value: 7500,
            currency: 'USD',
            items: [{ item_id: 'cohort-full', item_name: 'Amplified AI Accelerator, Paid in Full', price: 7500, quantity: 1 }],
          },
        ],
      ]);
      expect(metaPurchases()).toEqual([
        [
          'track',
          'Purchase',
          { value: 7500, currency: 'USD', content_name: 'Amplified AI Accelerator, Paid in Full', content_ids: ['cohort-full'], content_type: 'product', num_items: 1 },
          { eventID: 'cs_test_paid000000001' },
        ],
      ]);
    });

    it('fires once per session id: a reload sends nothing more, another session sends its own', () => {
      reload();
      expect(purchases()).toHaveLength(1);
      reload();
      expect(purchases()).toHaveLength(0);
      expect(metaPurchases()).toHaveLength(0);
      // The page view still counts on the reload.
      expect(fbqCalls()).toEqual([['set', 'autoConfig', false, '1835170747490806'], ['init', '1835170747490806'], ['track', 'PageView']]);
      reload('cs_test_other00000001');
      expect(purchases()).toHaveLength(1);
    });

    it('sends 0, never a guess, when the order has no amount', () => {
      reload('cs_test_trial00000001', { 'data-purchase-value': '', 'data-purchase-item': 'agent-monthly', 'data-purchase-name': 'Amplified Agent Plan, Monthly' });
      expect(purchases()[0]![2]).toMatchObject({ value: 0, items: [{ item_id: 'agent-monthly', item_name: 'Amplified Agent Plan, Monthly', price: 0, quantity: 1 }] });
    });

    it('sends nothing while the payment is confirming, or for a session it cannot read', () => {
      reload('cs_test_pend000000001', { 'data-state': 'pending' });
      expect(purchases()).toEqual([]);
      reload('', {});
      expect(purchases()).toEqual([]);
      reload('cs_test_paid000000009', { 'data-state': 'unknown' });
      expect(metaPurchases()).toEqual([]);
    });
  });

  describe('consent and Global Privacy Control (D-279)', () => {
    const banner = () => document.querySelector<HTMLElement>('[data-ai-consent-banner]');
    const button = (what: string) => document.querySelector<HTMLElement>(`[data-ai-consent="${what}"]`)!;
    const setGpc = (on: boolean | undefined) =>
      Object.defineProperty(window.navigator, 'globalPrivacyControl', { value: on, configurable: true });
    afterEach(() => setGpc(undefined));

    it('loads nothing on a first visit, and asks: a banner with Reject and Accept and a link to the Cookie Policy', () => {
      document.body.innerHTML = '<footer><p>Footer</p></footer>';
      run('https://www.amplifiedimpact.io/', null);
      expect(scripts()).toEqual([]);
      expect(win.dataLayer).toBeUndefined();
      expect(win.fbq).toBeUndefined();
      expect(banner()?.getAttribute('role')).toBe('region');
      expect(banner()?.getAttribute('aria-label')).toBe('Cookie choices');
      expect(Array.from(banner()!.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Reject', 'Accept']);
      expect(banner()!.querySelector('a')!.getAttribute('href')).toBe('/privacy#cookies');
      // Cookie Settings and Cookie Policy, at the end of the footer.
      const links = document.querySelector('footer [data-ai-consent-links]')!;
      expect(links.querySelector('button')!.textContent).toBe('Cookie Settings');
      expect(links.querySelector('a')!.textContent).toBe('Cookie Policy');
      expect(links.querySelector('a')!.getAttribute('href')).toBe('/privacy#cookies');
    });

    it('sends no event before consent: a Buy click on a first visit sends nothing', () => {
      run('https://www.amplifiedimpact.io/offer', null);
      document.body.insertAdjacentHTML('beforeend', '<a id="buy" data-ai-cart="cohort-full" data-ai-item="x" href="https://buy.stripe.com/test_full">Buy</a>');
      document.addEventListener('click', (e) => e.preventDefault());
      document.querySelector<HTMLElement>('#buy')!.click();
      expect(win.dataLayer).toBeUndefined();
      expect(win.fbq).toBeUndefined();
    });

    it('loads both tags when Accept is chosen, and remembers it', () => {
      run('https://www.amplifiedimpact.io/', null);
      button('accept').click();
      expect(banner()).toBeNull();
      expect(localStorage.getItem('ai-consent')).toBe('granted');
      expect(scripts()).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TSQ5YB5BCP', 'https://connect.facebook.net/en_US/fbevents.js']);
      expect(fbqCalls()[0]).toEqual(['set', 'autoConfig', false, '1835170747490806']);
    });

    it('loads nothing when Reject is chosen, remembers it, and does not ask again', () => {
      run('https://www.amplifiedimpact.io/', null);
      button('reject').click();
      expect(localStorage.getItem('ai-consent')).toBe('denied');
      expect(scripts()).toEqual([]);
      reset();
      run('https://www.amplifiedimpact.io/', null);
      expect(banner()).toBeNull();
      expect(scripts()).toEqual([]);
    });

    it('reopens the choice from Cookie Settings', () => {
      run('https://www.amplifiedimpact.io/', 'denied');
      expect(banner()).toBeNull();
      button('open').click();
      expect(banner()).not.toBeNull();
      button('accept').click();
      expect(scripts()).toHaveLength(2);
    });

    it('drops the tags’ cookies and reloads when a visitor who accepted rejects', () => {
      run('https://www.amplifiedimpact.io/', 'granted');
      document.cookie = '_ga=GA1.1.1; path=/';
      document.cookie = '_fbp=fb.1.1; path=/';
      document.cookie = 'keep=1; path=/';
      const reload = vi.fn();
      const real = window.location;
      Object.defineProperty(window, 'location', { value: { ...real, hostname: real.hostname, pathname: real.pathname, reload }, configurable: true });
      try {
        button('open').click();
        button('reject').click();
      } finally {
        Object.defineProperty(window, 'location', { value: real, configurable: true });
      }
      expect(localStorage.getItem('ai-consent')).toBe('denied');
      expect(reload).toHaveBeenCalledTimes(1);
      expect(document.cookie).not.toMatch(/_ga=|_fbp=/);
      expect(document.cookie).toContain('keep=1');
      document.cookie = 'keep=; Max-Age=0; path=/';
    });

    it('never loads a tag and never asks when the browser sends Global Privacy Control, even after an earlier Accept', () => {
      setGpc(true);
      run('https://www.amplifiedimpact.io/offer', 'granted');
      expect(scripts()).toEqual([]);
      expect(win.dataLayer).toBeUndefined();
      expect(win.fbq).toBeUndefined();
      expect(banner()).toBeNull();
      // Cookie Settings says why, with nothing to accept.
      button('open').click();
      expect(banner()!.textContent).toContain('Global Privacy Control');
      expect(banner()!.querySelector('[data-ai-consent="accept"]')).toBeNull();
      button('close').click();
      expect(banner()).toBeNull();
      expect(scripts()).toEqual([]);
    });

    it('sends no Purchase before consent, and keeps it for after Accept', () => {
      for (const [k, v] of Object.entries({ 'data-state': 'confirmed', 'data-purchase-id': 'cs_test_wait000000001', 'data-purchase-value': '79', 'data-purchase-item': 'insiders-agent-monthly' }))
        document.body.setAttribute(k, v);
      run('https://www.amplifiedimpact.io/offer/welcome', null);
      expect(win.dataLayer).toBeUndefined();
      expect(localStorage.getItem('ai-purchase-sent:cs_test_wait000000001')).toBeNull();
      button('accept').click();
      expect(gtagCalls().filter((c) => c[1] === 'purchase')).toHaveLength(1);
    });

    it('keeps the Meta Pixel off a page that plays a video or is marked data-ai-no-pixel; GA4 still loads', () => {
      for (const html of ['<video src="/x.mp4"></video>', '<main data-ai-no-pixel></main>']) {
        reset();
        document.body.innerHTML = html;
        run('https://www.amplifiedimpact.io/appointment-follow-up');
        expect(scripts(), html).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TSQ5YB5BCP']);
        expect(win.fbq, html).toBeUndefined();
        expect(gtagCalls().map((c) => c[0])).toEqual(['js', 'config']);
      }
    });

    it('adds no banner and no footer link off www', () => {
      run('https://learn.amplifiedimpact.io/offer', null);
      expect(banner()).toBeNull();
      expect(document.querySelector('[data-ai-consent-links]')).toBeNull();
    });
  });
});
