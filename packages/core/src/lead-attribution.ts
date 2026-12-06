// Revenue › Lead Magnets (D-291): the five free skills Spring promotes, and the rules for the first-party tags a visit
// and an opt-in carry. The API cleans every value with these functions before it stores one. The free-skill pages'
// own scripts send the tags as they are (apps/web/src/guides/lead-visit.ts and its copy in src/ai101/): an inlined
// page script cannot share a module, so they keep their own list of the five pages, which their test holds to this one.

/** The five free skills, in the Library's order (`FREE_FIVE`), with each page's path and its Library title. */
export const LEAD_MAGNETS = [
  { page: 'ai-brain-setup', title: 'AI Brain Setup' },
  { page: 'voice-profile', title: 'Sounds Like You: Your AI Voice Profile' },
  { page: 'ai-brain-tuneup', title: 'AI Brain Tune-Up' },
  { page: 'perfect-week', title: 'Perfect Week' },
  { page: 'inbox-meeting-follow-through', title: 'Inbox and Meeting Follow-Through' },
] as const;

export type LeadMagnetPage = (typeof LEAD_MAGNETS)[number]['page'];

export const LEAD_MAGNET_PAGES: readonly LeadMagnetPage[] = LEAD_MAGNETS.map((m) => m.page);

export const isLeadMagnetPage = (v: unknown): v is LeadMagnetPage => typeof v === 'string' && (LEAD_MAGNET_PAGES as readonly string[]).includes(v);

/**
 * The page that opens on its own page as soon as someone signs up (no account, no emailed link), so each of its
 * sign-ups counts as opened. The other four open in the learner's account, which `skill_opens_daily` counts.
 */
export const OPENS_ON_PAGE: readonly LeadMagnetPage[] = ['voice-profile'];

/** A browser's id: 16 random bytes, hex, kept in the page's localStorage. Never derived from anything about the person. */
export const VISITOR_ID = /^[a-f0-9]{32}$/;

export const isVisitorId = (v: unknown): v is string => typeof v === 'string' && VISITOR_ID.test(v);

/**
 * What every made-up row's browser id starts with (`db:seed:lead-magnets`). It is never a browser's id (`isVisitorId`
 * refuses it, so neither the visit beacon nor an opt-in can store one), so a row carrying it is seed data, and Revenue ›
 * Lead Magnets marks its report Sample Data while the database holds any.
 */
export const SEED_VISITOR_PREFIX = 'seed-';

export const isSeedVisitorId = (v: unknown): v is string => typeof v === 'string' && v.startsWith(SEED_VISITOR_PREFIX);

/** The four UTM parameters, as they appear in a link. */
export const UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;

/** The four tags, as stored. A missing or empty tag is null. */
export interface UtmTags {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
}

export const NO_TAGS: UtmTags = { utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null };

/** The longest tag kept. Anything longer is cut, never refused: a long campaign name is still a visit. */
export const TAG_MAX = 100;

/** `?src=`'s rule since D-028 (`routes/ai101.ts`'s SRC), kept for the visit too. */
export const SRC_MAX = 32;

/**
 * One tag, cleaned: trimmed, lower case, each run of spaces one hyphen, only letters, digits, `.`, `_`, `~` and `-`
 * kept, and at most `max` characters. Anything else, and an empty result, is null. ManyChat links are typed by hand,
 * so `Instagram` and `instagram ` are the same source.
 */
export function cleanTag(v: unknown, max = TAG_MAX): string | null {
  if (typeof v !== 'string') return null;
  const out = v
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._~-]/g, '')
    .slice(0, max);
  return out.length > 0 ? out : null;
}

/** The four tags from a query string (`?utm_source=instagram&…`, with or without the `?`). Never throws. */
export function tagsFromQuery(search: string | null | undefined): UtmTags {
  if (!search) return NO_TAGS;
  try {
    const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    return {
      utmSource: cleanTag(q.get('utm_source')),
      utmMedium: cleanTag(q.get('utm_medium')),
      utmCampaign: cleanTag(q.get('utm_campaign')),
      utmContent: cleanTag(q.get('utm_content')),
    };
  } catch {
    return NO_TAGS;
  }
}

/** The four tags from a JSON body's `utmSource`…`utmContent`. */
export const tagsFromBody = (b: Partial<Record<keyof UtmTags, unknown>> | null | undefined): UtmTags => ({
  utmSource: cleanTag(b?.utmSource),
  utmMedium: cleanTag(b?.utmMedium),
  utmCampaign: cleanTag(b?.utmCampaign),
  utmContent: cleanTag(b?.utmContent),
});

export const hasTags = (t: UtmTags): boolean => t.utmSource !== null || t.utmMedium !== null || t.utmCampaign !== null || t.utmContent !== null;

/** The referring site's host only (`l.instagram.com`), never its path or query. Null when there is none or it is unreadable. */
export function referrerHost(v: unknown): string | null {
  if (typeof v !== 'string' || v.length === 0 || v.length > 2048) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return cleanTag(u.hostname);
  } catch {
    return null;
  }
}

/** The free-skill page a path is (`/ai-brain-setup`, `/ai-brain-setup/`), or null. */
export function leadMagnetOfPath(pathname: string): LeadMagnetPage | null {
  const slug = pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return isLeadMagnetPage(slug) ? slug : null;
}

/** A second view of the same page by the same browser within this long is the same visit (a reload, a back button). */
export const VISIT_WINDOW_MS = 30 * 60_000;
