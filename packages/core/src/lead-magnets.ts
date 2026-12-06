// Revenue › Lead Magnets (D-291): the report behind `GET /api/console/lead-magnets`, built from first-party rows only
// (the free-skill pages' own visits, the opt-ins, guided-setup opens and payments). The API reads the rows, leaving out
// every test account (`users.is_test`); this file counts them, so the fixture and the API share one set of rules.
import { addDays, dayList, lastDays, programDayStart } from './console-usage';
import { LEAD_MAGNETS, NO_TAGS, OPENS_ON_PAGE, cleanTag, hasTags, isLeadMagnetPage } from './lead-attribution';
import type { LeadMagnetPage, UtmTags } from './lead-attribution';

/** The range presets, the first the default (the last 30 days in the program zone, CT). */
export const LEAD_MAGNET_RANGES = [
  { days: 30, label: 'Last 30 days' },
  { days: 7, label: 'Last 7 days' },
  { days: 90, label: 'Last 90 days' },
] as const;

export type LeadMagnetDays = (typeof LEAD_MAGNET_RANGES)[number]['days'];

export const DEFAULT_LEAD_MAGNET_DAYS: LeadMagnetDays = 30;

const isDays = (n: number): n is LeadMagnetDays => LEAD_MAGNET_RANGES.some((r) => r.days === n);

/** A range of program-zone days, both ends included, and the instants it covers (`toMs` exclusive). */
export interface LeadMagnetRange {
  days: LeadMagnetDays;
  from: string;
  to: string;
  fromMs: number;
  toMs: number;
}

/** The last `days` days in the program zone, ending today. */
export function leadMagnetRange(days: LeadMagnetDays, now: number): LeadMagnetRange {
  const { from, to } = lastDays(days, now);
  return { days, from, to, fromMs: programDayStart(from), toMs: programDayStart(addDays(to, 1)) };
}

/**
 * The All Sources filter's value for visits and sign-ups with no `utm_source` (untagged links, typed or bookmarked
 * addresses). Sources by UTM names the same rows "(direct)".
 */
export const DIRECT_SOURCE = '(direct)';

/** The source filter: null for every source, `DIRECT_SOURCE` for none, else one `utm_source` as stored (cleaned). */
export type LeadSourceFilter = string | null;

/** True when a row's tags fall under the source filter. */
export const matchesSource = (t: Pick<UtmTags, 'utmSource'>, source: LeadSourceFilter): boolean =>
  source === null || (source === DIRECT_SOURCE ? t.utmSource === null : t.utmSource === source);

/**
 * `?days=7|30|90`, 30 when absent, and `?source=`: absent for every source, `(direct)` for none, or one `utm_source`
 * exactly as stored (so already cleaned). Anything else is refused, never guessed.
 */
export function parseLeadMagnetsQuery(
  q: Record<string, unknown>,
  now: number,
): { ok: true; value: LeadMagnetRange; source: LeadSourceFilter } | { ok: false; field: 'days' | 'source' } {
  const raw = q.days;
  let range: LeadMagnetRange;
  if (raw === undefined || raw === '') range = leadMagnetRange(DEFAULT_LEAD_MAGNET_DAYS, now);
  else {
    const n = typeof raw === 'string' && /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
    if (!isDays(n)) return { ok: false, field: 'days' };
    range = leadMagnetRange(n, now);
  }
  const src = q.source;
  if (src === undefined || src === '') return { ok: true, value: range, source: null };
  if (src === DIRECT_SOURCE) return { ok: true, value: range, source: DIRECT_SOURCE };
  return typeof src === 'string' && cleanTag(src) === src ? { ok: true, value: range, source: src } : { ok: false, field: 'source' };
}

// ---------------------------------------------------------------------------------------------------------------------
// The rows the API reads (test accounts already left out)
// ---------------------------------------------------------------------------------------------------------------------

/** Visits per program-zone day and page. */
export interface LeadVisitDayRow {
  day: string;
  page: string;
  visits: number;
}

/** Visits and distinct browsers per set of tags. */
export interface LeadVisitSourceRow extends UtmTags {
  visits: number;
  visitors: number;
}

/** What the API counts over `lead_visits` for the range. */
export interface LeadVisitCounts {
  byDayPage: readonly LeadVisitDayRow[];
  /** Distinct browsers per page. */
  visitorsByPage: readonly { page: string; visitors: number }[];
  /** Distinct browsers across the five pages. */
  visitors: number;
  bySource: readonly LeadVisitSourceRow[];
  /** Visits with at least one UTM tag. */
  tagged: number;
  /**
   * Visits per link: a page and its `utm_source`, `utm_medium` and `utm_campaign`. A link with none of the three is told
   * apart by its `?src=` and the referring site's host, so Tracking Health can say where untagged visits come from.
   */
  byLink?: readonly LeadLinkRow[];
}

/** One link's visits in the range. `referrer` and `src` only for a link with no source, medium or campaign. */
export interface LeadLinkRow extends Omit<UtmTags, 'utmContent'> {
  page: string;
  referrer: string | null;
  src: string | null;
  visits: number;
}

/** One opt-in in the range, with what followed it. `person` groups one address's opt-ins and never leaves the API. */
export interface LeadSignupRow extends UtmTags {
  person: string;
  page: string;
  day: string;
  /** The opt-in came from a browser whose visit was recorded. */
  linked: boolean;
  /** The person opened that skill's guided setup (the four account skills). */
  opened: boolean;
  /** The person paid for a plan or a skill after this opt-in (not a comp, not refunded). */
  purchased: boolean;
  /**
   * What those payments came to, in cents: each paid plan order's checkout total (a two-pay's times the payments made, as
   * Revenue counts it) and each skill's price. 0 when nothing was bought.
   */
  revenueCents?: number;
}

/** The figures Tracking Health reads, over all time (not only the range). */
export interface LeadHealthRows {
  trackingSince: number | null;
  lastVisitAt: number | null;
  lastSignupAt: number | null;
  /** Rows left out because they belong to a test account, in the range. */
  testSignups: number;
  testVisits: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------------------------------------------------

export interface LeadCounts {
  visits: number;
  visitors: number;
  signups: number;
  opened: number;
  purchases: number;
  /** What the people who bought paid after signing up, each person once. */
  revenueCents: number;
}

export interface LeadSkillRow extends LeadCounts {
  page: LeadMagnetPage;
  title: string;
}

export interface LeadSourceRow extends LeadCounts, UtmTags {}

export interface LeadHealth extends LeadHealthRows {
  visitsTagged: number;
  signupsLinked: number;
  signupsTagged: number;
}

/** A link that is missing one or more of `utm_source`, `utm_medium` and `utm_campaign`. */
export interface LeadLinkIssue extends LeadLinkRow {
  title: string;
  missing: ('utm_source' | 'utm_medium' | 'utm_campaign')[];
}

/** Tracking Health's links: how many there were, how many carry all three tags, and the rest, busiest first. */
export interface LeadTracking {
  links: number;
  fullyTagged: number;
  issues: LeadLinkIssue[];
}

/** What `GET /api/console/lead-magnets` answers. */
export interface LeadMagnetsReport {
  days: LeadMagnetDays;
  from: string;
  to: string;
  asOf: number;
  /** True for made-up numbers: the fixture's, or the API's while the database holds seed rows (`SEED_VISITOR_PREFIX`). */
  sample: boolean;
  /** The source filter the figures follow (null: every source). */
  source: LeadSourceFilter;
  /** The All Sources filter's choices: every `utm_source` in the range, busiest first, `DIRECT_SOURCE` for none. */
  sourceOptions: string[];
  /** `signups` counts opt-ins; `people` the addresses behind them; `purchases` the people who paid after one. */
  totals: LeadCounts & { people: number };
  daily: { day: string; visits: number; signups: number }[];
  skills: LeadSkillRow[];
  sources: LeadSourceRow[];
  health: LeadHealth;
  tracking: LeadTracking;
}

/** The most rows Sources by UTM lists; the rest are summed into the totals only. */
export const SOURCES_MAX = 50;

/** The most links Tracking Health's answer carries (the page lists the busiest few). */
export const LINK_ISSUES_MAX = 50;

const LINK_TAGS = [
  ['utmSource', 'utm_source'],
  ['utmMedium', 'utm_medium'],
  ['utmCampaign', 'utm_campaign'],
] as const;

/** The links in the range, and those missing a tag, busiest first. */
function trackingOf(rows: readonly LeadLinkRow[]): LeadTracking {
  const links = rows.filter((l) => isLeadMagnetPage(l.page) && l.visits > 0);
  const issues: LeadLinkIssue[] = links
    .map((l) => ({
      ...l,
      title: LEAD_MAGNETS.find((m) => m.page === l.page)?.title ?? l.page,
      missing: LINK_TAGS.filter(([k]) => l[k] === null).map(([, name]) => name),
    }))
    .filter((l) => l.missing.length > 0)
    .sort((a, b) => b.visits - a.visits || a.page.localeCompare(b.page) || JSON.stringify([a.utmSource, a.utmMedium, a.utmCampaign, a.referrer, a.src]).localeCompare(JSON.stringify([b.utmSource, b.utmMedium, b.utmCampaign, b.referrer, b.src])));
  return { links: links.length, fullyTagged: links.length - issues.length, issues: issues.slice(0, LINK_ISSUES_MAX) };
}

/** Every `utm_source` the rows carry, busiest first (visits and sign-ups together), `DIRECT_SOURCE` for none. */
function sourceOptionsOf(visits: readonly LeadVisitSourceRow[], signups: readonly LeadSignupRow[]): string[] {
  const weight = new Map<string, number>();
  const add = (src: string | null, n: number) => {
    const key = src ?? DIRECT_SOURCE;
    weight.set(key, (weight.get(key) ?? 0) + n);
  };
  for (const v of visits) add(v.utmSource, v.visits);
  for (const r of signups) add(r.utmSource, 1);
  return [...weight.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

const tagKey = (t: UtmTags): string => JSON.stringify([t.utmSource, t.utmMedium, t.utmCampaign, t.utmContent]);
const tagsOf = (t: UtmTags): UtmTags => ({ utmSource: t.utmSource, utmMedium: t.utmMedium, utmCampaign: t.utmCampaign, utmContent: t.utmContent });

/**
 * The opt-ins' counts: each opt-in once, each paying person once. A person's revenue is what they paid after their
 * earliest opt-in among these rows (each row's figure counts from that row's own opt-in, so the earliest is the most).
 */
function signupCounts(rows: readonly LeadSignupRow[]): Pick<LeadCounts, 'signups' | 'opened' | 'purchases' | 'revenueCents'> & { people: number } {
  const people = new Set(rows.map((r) => r.person));
  const paid = new Map<string, number>();
  for (const r of rows) if (r.purchased) paid.set(r.person, Math.max(paid.get(r.person) ?? 0, r.revenueCents ?? 0));
  return {
    signups: rows.length,
    opened: rows.filter((r) => r.opened || OPENS_ON_PAGE.includes(r.page as LeadMagnetPage)).length,
    purchases: paid.size,
    revenueCents: [...paid.values()].reduce((a, c) => a + c, 0),
    people: people.size,
  };
}

/** The source filter behind a report, and the filter's choices when the API has already counted them over every source. */
export interface LeadReportFilter {
  source?: LeadSourceFilter;
  sourceOptions?: readonly string[];
}

/**
 * The report from the database's rows. Every one of the five skills and every day of the range is listed, zeros
 * included. The API has already applied the source filter to the rows; `filter` says which, and the filter's choices.
 */
export function leadMagnetsReport(
  range: LeadMagnetRange,
  visits: LeadVisitCounts,
  signupRows: readonly LeadSignupRow[],
  health: LeadHealthRows,
  asOf: number,
  sample = false,
  filter: LeadReportFilter = {},
): LeadMagnetsReport {
  const signups = signupRows.filter((r) => isLeadMagnetPage(r.page) && r.day >= range.from && r.day <= range.to);
  const dayVisits = visits.byDayPage.filter((r) => isLeadMagnetPage(r.page));

  const daily = dayList(range.from, range.to).map((day) => ({
    day,
    visits: dayVisits.filter((r) => r.day === day).reduce((n, r) => n + r.visits, 0),
    signups: signups.filter((r) => r.day === day).length,
  }));

  const skills: LeadSkillRow[] = LEAD_MAGNETS.map(({ page, title }) => {
    const { people: _people, ...counts } = signupCounts(signups.filter((r) => r.page === page));
    return {
      page,
      title,
      visits: dayVisits.filter((r) => r.page === page).reduce((n, r) => n + r.visits, 0),
      visitors: visits.visitorsByPage.find((r) => r.page === page)?.visitors ?? 0,
      ...counts,
    };
  });

  // Sources: a visit by its own tags; an opt-in by its first touch. "Direct or untagged" is the row with no tags.
  const byTag = new Map<string, { tags: UtmTags; visits: number; visitors: number; rows: LeadSignupRow[] }>();
  const slot = (t: UtmTags) => {
    const key = tagKey(t);
    const found = byTag.get(key);
    if (found) return found;
    const made = { tags: tagsOf(t), visits: 0, visitors: 0, rows: [] as LeadSignupRow[] };
    byTag.set(key, made);
    return made;
  };
  for (const v of visits.bySource) {
    const s = slot(v);
    s.visits += v.visits;
    s.visitors += v.visitors;
  }
  for (const r of signups) slot(r).rows.push(r);
  const sources: LeadSourceRow[] = [...byTag.values()]
    .map((s) => {
      const { people: _people, ...counts } = signupCounts(s.rows);
      return { ...s.tags, visits: s.visits, visitors: s.visitors, ...counts };
    })
    .sort((a, b) => b.signups - a.signups || b.visits - a.visits || b.purchases - a.purchases || tagKey(a).localeCompare(tagKey(b)))
    .slice(0, SOURCES_MAX);

  const totalVisits = dayVisits.reduce((n, r) => n + r.visits, 0);
  return {
    days: range.days,
    from: range.from,
    to: range.to,
    asOf,
    sample,
    source: filter.source ?? null,
    sourceOptions: filter.sourceOptions ? [...filter.sourceOptions] : sourceOptionsOf(visits.bySource, signups),
    totals: { visits: totalVisits, visitors: visits.visitors, ...signupCounts(signups) },
    daily,
    skills,
    sources,
    health: {
      ...health,
      visitsTagged: visits.tagged,
      signupsLinked: signups.filter((r) => r.linked).length,
      signupsTagged: signups.filter((r) => hasTags(r)).length,
    },
    tracking: trackingOf(visits.byLink ?? []),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Tracking Health
// ---------------------------------------------------------------------------------------------------------------------

export type LeadHealthTone = 'ok' | 'warn' | 'info';

/** A visit within this long means the pages are sending visits. */
export const VISIT_QUIET_MS = 2 * 86_400_000;

/** At or above this share, tagging (or matching opt-ins to visits) is healthy. */
export const HEALTHY_SHARE = 0.8;

export interface LeadHealthCheck {
  key: 'visits' | 'tagged' | 'linked' | 'firstTouch' | 'tests';
  tone: LeadHealthTone;
  /** The share, 0 to 1, where the check is one; null when there is nothing to divide. */
  share: number | null;
  count: number;
  of: number;
}

const shareCheck = (key: 'tagged' | 'linked' | 'firstTouch', count: number, of: number): LeadHealthCheck => {
  const share = of > 0 ? count / of : null;
  return { key, count, of, share, tone: share === null ? 'info' : share >= HEALTHY_SHARE ? 'ok' : 'warn' };
};

/** Each Tracking Health line's tone and figures. Every tone is shown with words, never color alone. */
export function leadHealthChecks(r: LeadMagnetsReport, now: number): LeadHealthCheck[] {
  const h = r.health;
  const quiet = h.lastVisitAt === null || now - h.lastVisitAt > VISIT_QUIET_MS;
  return [
    { key: 'visits', tone: quiet ? 'warn' : 'ok', share: null, count: r.totals.visits, of: r.totals.visits },
    shareCheck('tagged', h.visitsTagged, r.totals.visits),
    shareCheck('linked', h.signupsLinked, r.totals.signups),
    shareCheck('firstTouch', h.signupsTagged, r.totals.signups),
    { key: 'tests', tone: 'info', share: null, count: h.testSignups + h.testVisits, of: 0 },
  ];
}

/** A rate to one decimal ("12.5%"), or an en dash when there is nothing to divide by. A rate over 100% is shown as it is. */
export const pct = (n: number, of: number): string => (of > 0 ? `${(Math.round((n / of) * 1000) / 10).toFixed(1)}%` : '–');

// ---------------------------------------------------------------------------------------------------------------------
// The fixture's sample report (fixture mode only; the page marks it Sample Data)
// ---------------------------------------------------------------------------------------------------------------------

/** A small seeded generator, so the sample is the same on every load. */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const SAMPLE_TAGS: UtmTags[] = [
  { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-ai-brain-setup', utmContent: 'brain' },
  { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-voice-profile', utmContent: 'voice' },
  { utmSource: 'instagram', utmMedium: 'story', utmCampaign: null, utmContent: 'tuneup' },
  { utmSource: 'newsletter', utmMedium: 'email', utmCampaign: 'free-perfect-week', utmContent: 'week' },
  { utmSource: 'facebook', utmMedium: null, utmCampaign: 'free-inbox-follow-through', utmContent: 'inbox' },
];

/** Each page's share of untagged visits in the sample, and where they came from. */
const SAMPLE_UNTAGGED: readonly { share: number; referrer: string | null }[] = [
  { share: 0.15, referrer: 'l.instagram.com' },
  { share: 0, referrer: null },
  { share: 0, referrer: null },
  { share: 0.1, referrer: null },
  { share: 0, referrer: null },
];

/** Made-up numbers in the report's shape, for fixture mode, following the source filter. Never served by the API. */
export function sampleLeadMagnetsReport(range: LeadMagnetRange, now: number, source: LeadSourceFilter = null): LeadMagnetsReport {
  const r = rng(range.days * 7919);
  const days = dayList(range.from, range.to);
  const byDayPage = new Map<string, LeadVisitDayRow>();
  const signups: LeadSignupRow[] = [];
  const sourceVisits = new Map<string, LeadVisitSourceRow>();
  const links = new Map<string, LeadLinkRow>();
  const all: { utmSource: string | null; visits: number }[] = [];
  let person = 0;
  days.forEach((day, i) => {
    LEAD_MAGNETS.forEach(({ page }, p) => {
      // A weekly rhythm and a slow climb, so the chart reads like traffic.
      const wave = 1 + 0.35 * Math.sin(((i % 7) / 7) * Math.PI * 2);
      const n = Math.round((6 + 10 * r()) * (1 - p * 0.12) * (0.6 + i / days.length / 2) * wave);
      const tags = SAMPLE_TAGS[p] ?? NO_TAGS;
      const away = SAMPLE_UNTAGGED[p] ?? { share: 0, referrer: null };
      const untagged = Math.round(n * away.share);
      for (const [t, v, referrer] of [
        [tags, n - untagged, null],
        [NO_TAGS, untagged, away.referrer],
      ] as const) {
        if (v === 0) continue;
        all.push({ utmSource: t.utmSource, visits: v });
        if (!matchesSource(t, source)) continue;
        const dp = byDayPage.get(`${day}|${page}`) ?? { day, page, visits: 0 };
        dp.visits += v;
        byDayPage.set(`${day}|${page}`, dp);
        const key = tagKey(t);
        const row = sourceVisits.get(key) ?? { ...t, visits: 0, visitors: 0 };
        row.visits += v;
        row.visitors += Math.round(v * 0.85);
        sourceVisits.set(key, row);
        const linkKey = JSON.stringify([page, t.utmSource, t.utmMedium, t.utmCampaign, referrer]);
        const link = links.get(linkKey) ?? { page, utmSource: t.utmSource, utmMedium: t.utmMedium, utmCampaign: t.utmCampaign, referrer, src: null, visits: 0 };
        link.visits += v;
        links.set(linkKey, link);
      }
      const opt = Math.round(n * (0.18 + 0.1 * r()));
      for (let k = 0; k < opt; k++) {
        person += 1;
        const tagged = r() > away.share;
        const purchased = r() > 0.93;
        const row: LeadSignupRow = {
          person: `sample-${person}`,
          page,
          day,
          ...(tagged ? tags : NO_TAGS),
          linked: r() > 0.1,
          opened: r() > 0.45,
          purchased,
          revenueCents: purchased ? (r() > 0.7 ? 99_700 : 3_700) : 0,
        };
        if (matchesSource(row, source)) signups.push(row);
      }
    });
  });
  const dayRows = [...byDayPage.values()];
  const totalVisits = dayRows.reduce((n, d) => n + d.visits, 0);
  const visits: LeadVisitCounts = {
    byDayPage: dayRows,
    visitorsByPage: LEAD_MAGNETS.map(({ page }) => ({ page, visitors: Math.round(dayRows.filter((d) => d.page === page).reduce((n, d) => n + d.visits, 0) * 0.82) })),
    visitors: Math.round(totalVisits * 0.78),
    bySource: [...sourceVisits.values()],
    tagged: [...sourceVisits.values()].filter((s) => hasTags(s)).reduce((n, s) => n + s.visits, 0),
    byLink: [...links.values()],
  };
  const health: LeadHealthRows = { trackingSince: range.fromMs - 14 * 86_400_000, lastVisitAt: now - 41 * 60_000, lastSignupAt: now - 2 * 3_600_000, testSignups: 3, testVisits: 11 };
  return leadMagnetsReport(range, visits, signups, health, now, true, { source, sourceOptions: sourceOptionsOf(all.map((a) => ({ ...NO_TAGS, utmSource: a.utmSource, visitors: 0, visits: a.visits })), []) });
}
