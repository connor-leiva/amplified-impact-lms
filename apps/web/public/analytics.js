/* global window, document, location, localStorage, navigator */
// Google Analytics 4 and the Meta Pixel on the public www site, and nowhere else (DECISIONS.md D-155),
// and only with the visitor's consent (D-279).
//
// A first-party file, so the CSP's `script-src 'self'` admits it with no inline script and no hash.
// The API adds `<script src="/analytics.js" defer>` to every www marketing page as it reads them at
// boot (`apps/api/src/lib/analytics.ts`): the homepage, /offer and /forum, the sales pages, the skill
// landing pages, the library, /ai101 and /offer/welcome. Never the learn app, the admin console or the
// legal pages. It also runs only on www.amplifiedimpact.io, so a public page opened on the learn host
// (or a local or preview build) loads no tag, no banner and no footer link at all.
//
// Consent (D-279):
//   - Nothing non-essential loads until the visitor chooses Accept in the cookie banner. The choice is
//     kept in this browser (`localStorage`, key `ai-consent`), which is the one essential item here.
//   - A browser that sends Global Privacy Control (`navigator.globalPrivacyControl === true`) never
//     loads either tag, and is never asked: the banner does not appear, and Cookie Settings says why.
//   - Cookie Settings and Cookie Policy are added to the bottom of every page that carries this file,
//     so the choice can be changed at any time. Rejecting after accepting deletes the two tags'
//     cookies and reloads the page without them.
//   - Meta's automatic configuration (automatic advanced matching and its own button tracking) is off.
//   - The Meta Pixel stays off any page that plays a video (`<video>`) or is marked `data-ai-no-pixel`
//     (VPPA): such a page gets GA4 alone, even with consent.
//
// What it sends, once consent is given:
//   - every page: GA4's page_view (gtag's `config`) and Meta's PageView;
//   - a Buy button (a Stripe Payment Link, labelled by the API with `data-ai-cart` / `data-ai-item`):
//     GA4 `begin_checkout` and Meta `InitiateCheckout`, with the plan's name;
//   - the Clarity Call's button (`data-ai-event="clarity_call_click"`, D-161): GA4 `clarity_call_click`
//     and Meta's custom `ClarityCallClick`, each with the page's path as `page`;
//   - /offer/welcome once the order is confirmed: GA4 `purchase` and Meta `Purchase`, with the value,
//     currency and product the server read from the order, and the Checkout Session id as the
//     transaction id and the event id. Once per session id: a reload, a second tab or the back button
//     sends nothing more.
// No name, email or phone is ever sent.
(function () {
  'use strict';

  var GA4_ID = 'G-TSQ5YB5BCP';
  var META_PIXEL_ID = '1835170747490806';
  var HOSTS = ['www.amplifiedimpact.io'];
  var STRIPE_LINK = /^https:\/\/buy\.stripe\.com\//;
  var SENT = 'ai-purchase-sent:';
  var CONSENT_KEY = 'ai-consent';
  var POLICY_HREF = '/privacy#cookies';
  // The cookies the two tags set, deleted when a visitor who accepted changes their mind.
  var TAG_COOKIES = /^(_ga|_ga_.*|_gid|_gat.*|_fbp|_fbc)$/;

  var COPY = {
    region: 'Cookie choices',
    text: 'We use analytics and advertising cookies from Google and Meta to see how the site is used and to measure our ads, but only if you accept. The site works the same either way.',
    gpc: 'Your browser sends a Global Privacy Control signal, so we don’t load analytics or advertising cookies on this browser.',
    accept: 'Accept',
    reject: 'Reject',
    close: 'Close',
    settings: 'Cookie Settings',
    policy: 'Cookie Policy',
  };

  if (HOSTS.indexOf(location.hostname) === -1) return;
  if (window.__aiAnalytics) return; // loaded twice: once is enough
  var self = {};
  window.__aiAnalytics = self;

  // --- the choice -----------------------------------------------------------------------------------
  function gpc() {
    return navigator.globalPrivacyControl === true;
  }
  function stored() {
    try {
      var v = localStorage.getItem(CONSENT_KEY);
      return v === 'granted' || v === 'denied' ? v : null;
    } catch {
      return null; // storage refused: no choice is remembered, so nothing loads until one is made
    }
  }
  function store(v) {
    try {
      localStorage.setItem(CONSENT_KEY, v);
    } catch {
      // Storage refused (a private window): the choice holds for this page only.
    }
  }

  var started = false;
  var pixel = false;

  function load(src) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  }

  /** A page that plays a video, or says it names lesson content, never carries the Meta Pixel (VPPA). */
  function pixelAllowed() {
    return !document.querySelector('video, [data-ai-no-pixel]');
  }

  /** The two tags, after Accept. Never with GPC. Once per page. */
  function start() {
    if (started || gpc()) return;
    started = true;

    // --- GA4 (gtag.js) ----------------------------------------------------------------------------
    window.dataLayer = window.dataLayer || [];
    function gtag() {
      // gtag.js reads an `arguments` object, not an array: this is Google's own snippet, as code.
      window.dataLayer.push(arguments);
    }
    window.gtag = window.gtag || gtag;
    window.gtag('js', new Date());
    window.gtag('config', GA4_ID); // sends page_view
    load('https://www.googletagmanager.com/gtag/js?id=' + GA4_ID);

    // --- Meta Pixel (fbevents.js) -----------------------------------------------------------------
    if (pixelAllowed()) {
      pixel = true;
      if (!window.fbq) {
        var fbq = function () {
          if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
          else fbq.queue.push(arguments);
        };
        if (!window._fbq) window._fbq = fbq;
        fbq.push = fbq;
        fbq.loaded = true;
        fbq.version = '2.0';
        fbq.queue = [];
        window.fbq = fbq;
        load('https://connect.facebook.net/en_US/fbevents.js');
      }
      // Before `init`: no automatic advanced matching and no automatic button tracking.
      window.fbq('set', 'autoConfig', false, META_PIXEL_ID);
      window.fbq('init', META_PIXEL_ID);
      window.fbq('track', 'PageView');
    }

    purchase();
  }

  function ga() {
    if (started) window.gtag.apply(null, arguments);
  }
  function meta() {
    if (pixel) window.fbq.apply(null, arguments);
  }

  /** Delete the two tags' cookies, on this host and on the parent domain. */
  function clearTagCookies() {
    var names = document.cookie.split(';').map(function (c) {
      return c.split('=')[0].trim();
    });
    var host = location.hostname;
    var parent = host.replace(/^www\./, '');
    names.forEach(function (name) {
      if (!TAG_COOKIES.test(name)) return;
      [host, '.' + parent, ''].forEach(function (domain) {
        document.cookie = name + '=; Max-Age=0; path=/' + (domain ? '; domain=' + domain : '');
      });
    });
  }

  // --- the banner and Cookie Settings -----------------------------------------------------------------
  var STYLE =
    '.ai-consent{position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483000;max-width:640px;margin:0 auto;' +
    'padding:16px;border-radius:12px;border:1px solid var(--line, var(--line-default, GrayText));background:var(--surface-raised, var(--bg-surface, Canvas));' +
    'color:var(--ink, var(--text-primary, CanvasText));font:inherit;font-size:14px;line-height:20px;box-shadow:0 8px 24px color-mix(in srgb, CanvasText 18%, transparent)}' +
    '.ai-consent p{margin:0}' +
    '.ai-consent a{color:inherit;text-decoration:underline}' +
    '.ai-consent-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}' +
    '.ai-consent-actions button{min-height:44px;min-width:96px;padding:0 16px;border-radius:8px;font:inherit;font-weight:600;cursor:pointer;' +
    'border:1px solid var(--ink, var(--action-primary, CanvasText));background:var(--ink, var(--action-primary, CanvasText));color:var(--surface, var(--action-on-primary, Canvas))}' +
    '.ai-consent button:focus-visible,.ai-consent-links button:focus-visible,.ai-consent a:focus-visible,.ai-consent-links a:focus-visible{outline:2px solid currentColor;outline-offset:2px}' +
    '.ai-consent-links{margin:16px 0 0;font-size:14px;line-height:20px;color:var(--ink-muted, var(--text-secondary, inherit))}' +
    '.ai-consent-links button{padding:0;border:0;background:none;color:inherit;font:inherit;text-decoration:underline;cursor:pointer}' +
    '.ai-consent-links a{color:inherit}';

  var banner = null;

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    if (text) e.textContent = text;
    return e;
  }

  function ensureStyle() {
    if (document.getElementById('ai-consent-style')) return;
    var s = el('style', { id: 'ai-consent-style' });
    s.textContent = STYLE;
    document.head.appendChild(s);
  }

  function closeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function choose(v) {
    var before = stored();
    store(v);
    closeBanner();
    if (v === 'granted') start();
    else if (started || before === 'granted') {
      // The tags cannot be unloaded from a running page: drop their cookies and load the page again.
      clearTagCookies();
      location.reload();
    }
  }

  /** The banner: Accept and Reject side by side, or, with GPC, why there is nothing to choose. */
  function openBanner() {
    if (!document.body) return;
    closeBanner();
    ensureStyle();
    banner = el('div', { class: 'ai-consent', role: 'region', 'aria-label': COPY.region, 'data-ai-consent-banner': '' });
    var p = el('p', {}, gpc() ? COPY.gpc : COPY.text + ' ');
    if (!gpc()) p.appendChild(el('a', { href: POLICY_HREF }, COPY.policy));
    banner.appendChild(p);
    var actions = el('div', { class: 'ai-consent-actions' });
    if (gpc()) {
      actions.appendChild(el('button', { type: 'button', 'data-ai-consent': 'close' }, COPY.close));
    } else {
      actions.appendChild(el('button', { type: 'button', 'data-ai-consent': 'reject' }, COPY.reject));
      actions.appendChild(el('button', { type: 'button', 'data-ai-consent': 'accept' }, COPY.accept));
    }
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  /** Cookie Settings and Cookie Policy, at the end of the page's footer (or of the page, with none). */
  function addFooterLinks() {
    if (!document.body || document.querySelector('[data-ai-consent-links]')) return;
    ensureStyle();
    var footers = document.querySelectorAll('footer');
    var foot = footers.length ? footers[footers.length - 1] : null;
    // Inside the footer's own content column (`.wrap`, `.inner`) when it has one, so the links sit in its gutter.
    var inner = foot && foot.lastElementChild && foot.lastElementChild.tagName === 'DIV' ? foot.lastElementChild : null;
    var host = inner || foot || document.body;
    var p = el('p', { class: 'ai-consent-links', 'data-ai-consent-links': '' });
    p.appendChild(el('button', { type: 'button', 'data-ai-consent': 'open' }, COPY.settings));
    p.appendChild(document.createTextNode(' · '));
    p.appendChild(el('a', { href: POLICY_HREF }, COPY.policy));
    host.appendChild(p);
  }

  document.addEventListener('click', function (e) {
    if (window.__aiAnalytics !== self) return;
    var t = e.target;
    var b = t && t.closest ? t.closest('[data-ai-consent]') : null;
    if (!b) return;
    var what = b.getAttribute('data-ai-consent');
    if (what === 'accept') choose('granted');
    else if (what === 'reject') choose('denied');
    else if (what === 'close') closeBanner();
    else if (what === 'open') openBanner();
  });

  // --- A call to action that is not a Buy button (D-161) -------------------------------------------
  // A link marked `data-ai-event="<name>"`, for a name listed here: GA4 gets that event with the page's
  // path, and Meta the custom event beside it, as every GA4 event here has its Meta twin. Today only
  // the Clarity Call card's button (`src/kit/clarity.ts`), which opens the booking page in a new tab,
  // so this page stays to send it. An unlisted name sends nothing.
  var CTA_EVENTS = { clarity_call_click: 'ClarityCallClick' };
  document.addEventListener(
    'click',
    function (e) {
      if (window.__aiAnalytics !== self || !started) return; // an earlier load of this file, or no consent
      var target = e.target;
      var a = target && target.closest ? target.closest('a[data-ai-event]') : null;
      if (!a) return;
      var name = a.getAttribute('data-ai-event');
      if (!Object.prototype.hasOwnProperty.call(CTA_EVENTS, name)) return;
      var page = location.pathname;
      ga('event', name, { page: page });
      meta('trackCustom', CTA_EVENTS[name], { page: page });
    },
    true,
  );

  // --- Buy: a Stripe Payment Link -----------------------------------------------------------------
  document.addEventListener(
    'click',
    function (e) {
      if (window.__aiAnalytics !== self || !started) return; // an earlier load of this file, or no consent
      var target = e.target;
      var a = target && target.closest ? target.closest('a[data-ai-cart]') : null;
      if (!a || !STRIPE_LINK.test(a.href)) return; // sold out, closed or "opens soon": no checkout
      var id = a.getAttribute('data-ai-cart');
      var name = a.getAttribute('data-ai-item') || id;
      ga('event', 'begin_checkout', { items: [{ item_id: id, item_name: name, quantity: 1 }] });
      meta('track', 'InitiateCheckout', { content_name: name, content_ids: [id], content_type: 'product', num_items: 1 });
    },
    true,
  );

  // --- Purchase: /offer/welcome, once the order is confirmed --------------------------------------
  // Only after consent (`start` calls it): a purchase made before Accept is not reported, and not marked sent.
  function purchase() {
    var b = document.body;
    if (!b || b.getAttribute('data-state') !== 'confirmed') return;
    var id = b.getAttribute('data-purchase-id') || '';
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return;
    try {
      if (localStorage.getItem(SENT + id)) return;
      localStorage.setItem(SENT + id, '1');
    } catch {
      // Storage refused (a private window): GA4 still drops a repeated transaction_id, and Meta a
      // repeated eventID, so sending is safer than not.
    }
    var value = Number(b.getAttribute('data-purchase-value'));
    if (!isFinite(value) || value < 0) value = 0;
    var currency = b.getAttribute('data-purchase-currency') || 'USD';
    var item = b.getAttribute('data-purchase-item') || '';
    var name = b.getAttribute('data-purchase-name') || item;
    ga('event', 'purchase', {
      transaction_id: id,
      value: value,
      currency: currency,
      items: [{ item_id: item, item_name: name, price: value, quantity: 1 }],
    });
    meta('track', 'Purchase', { value: value, currency: currency, content_name: name, content_ids: [item], content_type: 'product', num_items: 1 }, { eventID: id });
  }

  function boot() {
    addFooterLinks();
    if (gpc()) return; // never a tag, never a question
    var choice = stored();
    if (choice === 'granted') start();
    else if (choice === null) openBanner();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
