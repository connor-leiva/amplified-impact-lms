// Revenue › Lead Magnets (D-290): the report behind `GET /api/console/lead-magnets`, built from first-party rows only
// (the free-skill pages' own visits, the opt-ins, guided-setup opens and payments). The API reads the rows, leaving out
// every test account (`users.is_test`); this file counts them, so the fixture and the API share one set of rules.
import { addDays, dayList, lastDays, programDayStart } from './console-usage';
import { LEAD_MAGNETS, NO_TAGS, OPENS_ON_PAGE, hasTags, isLeadMagnetPage } from './lead-attribution';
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

/** `?days=7|30|90`, 30 when absent. Anything else is refused, never guessed. */
export function parseLeadMagnetsQuery(q: Record<string, unknown>, now: number): { ok: true; value: LeadMagnetRange } | { ok: false; field: 'days' } {
  const raw = q.days;
  if (raw === undefined || raw === '') return { ok: true, value: leadMagnetRange(DEFAULT_LEAD_MAGNET_DAYS, now) };
  const n = typeof raw === 'string' && /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
  return isDays(n) ? { ok: true, value: leadMagnetRange(n, now) } : { ok: false, field: 'days' };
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

/** What `GET /api/console/lead-magnets` answers. */
export interface LeadMagnetsReport {
  days: LeadMagnetDays;
  from: string;
  to: string;
  asOf: number;
  /** True only for the fixture's made-up numbers; the API's are always real. */
  sample: boolean;
  /** `signups` counts opt-ins; `people` the addresses behind them; `purchases` the people who paid after one. */
  totals: LeadCounts & { people: number };
  daily: { day: string; visits: number; signups: number }[];
  skills: LeadSkillRow[];
  sources: LeadSourceRow[];
  health: LeadHealth;
}

/** The most rows Sources by UTM lists; the rest are summed into the totals only. */
export const SOURCES_MAX = 50;

const tagKey = (t: UtmTags): string => JSON.stringify([t.utmSource, t.utmMedium, t.utmCampaign, t.utmContent]);
const tagsOf = (t: UtmTags): UtmTags => ({ utmSource: t.utmSource, utmMedium: t.utmMedium, utmCampaign: t.utmCampaign, utmContent: t.utmContent });

/** The opt-ins' counts: each opt-in once, each paying person once. */
function signupCounts(rows: readonly LeadSignupRow[]): Pick<LeadCounts, 'signups' | 'opened' | 'purchases'> & { people: number } {
  const people = new Set(rows.map((r) => r.person));
  const paid = new Set(rows.filter((r) => r.purchased).map((r) => r.person));
  return { signups: rows.length, opened: rows.filter((r) => r.opened || OPENS_ON_PAGE.includes(r.page as LeadMagnetPage)).length, purchases: paid.size, people: people.size };
}

/** The report from the database's rows. Every one of the five skills and every day of the range is listed, zeros included. */
export function leadMagnetsReport(range: LeadMagnetRange, visits: LeadVisitCounts, signupRows: readonly LeadSignupRow[], health: LeadHealthRows, asOf: number, sample = false): LeadMagnetsReport {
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

/** A rate as a whole percent ("12%"), or an en dash when there is nothing to divide by. A rate over 100% is shown as it is. */
export const pct = (n: number, of: number): string => (of > 0 ? `${Math.round((n / of) * 100)}%` : '–');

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
  { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-perfect-week', utmContent: 'week' },
  { utmSource: 'instagram', utmMedium: 'story', utmCampaign: 'free-ai-brain-tuneup', utmContent: 'tuneup' },
  { utmSource: 'facebook', utmMedium: 'dm', utmCampaign: 'free-inbox-follow-through', utmContent: 'inbox' },
  NO_TAGS,
];

/** Made-up numbers in the report's shape, for fixture mode. Never served by the API. */
export function sampleLeadMagnetsReport(range: LeadMagnetRange, now: number): LeadMagnetsReport {
  const r = rng(range.days * 7919);
  const days = dayList(range.from, range.to);
  const byDayPage: LeadVisitDayRow[] = [];
  const signups: LeadSignupRow[] = [];
  const sourceVisits = new Map<string, LeadVisitSourceRow>();
  let person = 0;
  days.forEach((day, i) => {
    LEAD_MAGNETS.forEach(({ page }, p) => {
      const n = Math.round((6 + 10 * r()) * (1 - p * 0.12) * (0.6 + i / days.length / 2));
      byDayPage.push({ day, page, visits: n });
      const tags = SAMPLE_TAGS[p] ?? NO_TAGS;
      const untagged = Math.round(n * 0.15);
      for (const [t, v] of [[tags, n - untagged], [NO_TAGS, untagged]] as const) {
        const key = tagKey(t);
        const row = sourceVisits.get(key) ?? { ...t, visits: 0, visitors: 0 };
        row.visits += v;
        row.visitors += Math.round(v * 0.85);
        sourceVisits.set(key, row);
      }
      const opt = Math.round(n * (0.18 + 0.1 * r()));
      for (let k = 0; k < opt; k++) {
        person += 1;
        const tagged = r() > 0.15;
        signups.push({
          person: `sample-${person}`,
          page,
          day,
          ...(tagged ? tags : NO_TAGS),
          linked: r() > 0.1,
          opened: r() > 0.45,
          purchased: r() > 0.93,
        });
      }
    });
  });
  const totalVisits = byDayPage.reduce((n, d) => n + d.visits, 0);
  const visits: LeadVisitCounts = {
    byDayPage,
    visitorsByPage: LEAD_MAGNETS.map(({ page }) => ({ page, visitors: Math.round(byDayPage.filter((d) => d.page === page).reduce((n, d) => n + d.visits, 0) * 0.82) })),
    visitors: Math.round(totalVisits * 0.78),
    bySource: [...sourceVisits.values()],
    tagged: [...sourceVisits.values()].filter((s) => hasTags(s)).reduce((n, s) => n + s.visits, 0),
  };
  const health: LeadHealthRows = { trackingSince: range.fromMs - 14 * 86_400_000, lastVisitAt: now - 41 * 60_000, lastSignupAt: now - 2 * 3_600_000, testSignups: 3, testVisits: 11 };
  return leadMagnetsReport(range, visits, signups, health, now, true);
}
