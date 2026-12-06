// /voice-profile's copy (Sounds Like You runs on /ai101's script), imported by this folder's `main.ts` and nothing
// else. On /ai101 and every other page it runs on, it sends and adds nothing.

// ---- Below this line, `src/guides/lead-visit.ts` and `src/ai101/lead-visit.ts` are the same, byte for byte. ----
//
// Revenue › Lead Magnets (D-290): what a free-skill page sends us about its own visit, and adds to its opt-in. Only on
// the five pages; every other page sends nothing and its opt-in body is unchanged.
//
// A random browser id, kept in this site's localStorage, ties a visit to the opt-in that may follow it. It is made from
// random bytes, never from anything about the person, and nothing else is stored. The page sends the link's UTM tags and
// `?src=` as they are, and the referring page; the API cleans every tag (`cleanTag`) and keeps only the referrer's host.
// Never an error: attribution must not cost the visitor anything, so every failure is silent.
//
// No imports, on purpose: a module two inlined page scripts both import is split into a chunk they cannot load
// (`ai101Inline` in src/ai101/vite-plugin.ts). `lead-visit.test.ts` holds both copies to the five pages and to each other.

export const VISIT_PATH = '/api/lead-magnets/visit';
export const VISITOR_KEY = 'ai-lead-vid';
/** `LEAD_MAGNET_PAGES` in @ai/core/lead-attribution, in its order. */
export const PAGES = ['ai-brain-setup', 'voice-profile', 'ai-brain-tuneup', 'perfect-week', 'inbox-meeting-follow-through'] as const;
/** A link's UTM parameter and the body field that carries it. */
const UTM: ReadonlyArray<readonly [string, string]> = [
  ['utm_source', 'utmSource'],
  ['utm_medium', 'utmMedium'],
  ['utm_campaign', 'utmCampaign'],
  ['utm_content', 'utmContent'],
];
/** Enough for any real tag; the API keeps 100 characters of the cleaned one. Keeps the body well under its 4 KB. */
const RAW_MAX = 200;
const VISITOR_ID = /^[a-f0-9]{32}$/;

type Loc = { pathname: string; search: string };
type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void };

/** The free skill this path is, or null. */
export function pageOf(pathname: string): string | null {
  const p = pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return (PAGES as readonly string[]).indexOf(p) >= 0 ? p : null;
}

function query(search: string): URLSearchParams | null {
  try {
    return new URLSearchParams(search);
  } catch {
    return null;
  }
}

/** The link's UTM tags, as they are (trimmed and capped), by body field; a tag that is absent or blank is left out. */
export function rawTags(search: string): Record<string, string> {
  const q = query(search);
  const out: Record<string, string> = {};
  if (!q) return out;
  for (const [param, field] of UTM) {
    const v = (q.get(param) || '').trim().slice(0, RAW_MAX);
    if (v) out[field] = v;
  }
  return out;
}

/** 16 random bytes, hex. `crypto.getRandomValues` is in every browser the pages support (Safari 11 on). */
function newVisitorId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += (bytes[i] as number).toString(16).padStart(2, '0');
  return hex;
}

let ephemeral: string | null = null;

function safeStorage(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** This browser's id: the stored one, or a new one stored now. With storage blocked, one id for this page load. */
export function visitorId(storage: Store | null = safeStorage()): string | null {
  try {
    let kept: string | null = null;
    try {
      kept = storage ? storage.getItem(VISITOR_KEY) : null;
    } catch {
      kept = null;
    }
    if (kept !== null && VISITOR_ID.test(kept)) return kept;
    const made = ephemeral || newVisitorId();
    ephemeral = made;
    try {
      if (storage) storage.setItem(VISITOR_KEY, made);
    } catch {
      // Private mode or full: this load's id still counts the visit.
    }
    return made;
  } catch {
    return null;
  }
}

/** The fields an opt-in from this page adds to its body: the browser id and the link's tags; `{}` on any other page. */
export function leadFields(loc: Loc = window.location): Record<string, string> {
  try {
    if (pageOf(loc.pathname) === null) return {};
    const vid = visitorId();
    const tags = rawTags(loc.search);
    return vid === null ? tags : { vid, ...tags };
  } catch {
    return {};
  }
}

/** Send this view, once, from one of the five pages. Returns the page it was sent for, or null when nothing was sent. */
export function sendLeadVisit(doc: { referrer: string } = document, loc: Loc = window.location, send: typeof fetch = fetch): string | null {
  try {
    const page = pageOf(loc.pathname);
    if (page === null) return null;
    const vid = visitorId();
    if (vid === null) return null;
    const q = query(loc.search);
    const src = q ? (q.get('src') || '').trim().slice(0, RAW_MAX) || null : null;
    const body = JSON.stringify({ vid, page, ...rawTags(loc.search), src, ref: doc.referrer ? doc.referrer.slice(0, 2 * RAW_MAX) : null });
    const sent = send(VISIT_PATH, { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body }) as Promise<unknown> | undefined;
    if (sent && typeof sent.catch === 'function') sent.catch(() => undefined);
    return page;
  } catch {
    return null;
  }
}
