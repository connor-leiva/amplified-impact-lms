// D-291: Revenue › Lead Magnets' words and figures, from `GET /api/console/lead-magnets` (`LeadMagnetsReport`, counted by
// `@ai/core/lead-magnets`), laid out as Connor's approved mockup (`docs/mockups/lead-magnets/`). Every figure is
// first-party and counted by the API; nothing is estimated, and nothing stands in for ManyChat or GoHighLevel. Labels are
// Title Case and descriptions sentence case, as on the Revenue pages beside it; every time goes through `adminStamp`.
import { adminStamp, dayLabel, dayLabelLong, toCsv, usdWhole } from '@ai/core';
import { DIRECT_SOURCE, LEAD_MAGNET_RANGES, leadHealthChecks, pct } from '@ai/core/lead-magnets';
import type { LeadLinkIssue, LeadMagnetDays, LeadMagnetRange, LeadMagnetsReport, LeadSourceFilter } from '@ai/core/lead-magnets';
import { LEAD_MAGNETS } from '@ai/core/lead-attribution';
import type { UtmTags } from '@ai/core/lead-attribution';

export const LEAD_MAGNETS_COPY = {
  title: 'Lead Magnets',
  description: 'Visits, sign-ups and follow-on purchases for the five free skills, from our own records. Test accounts are left out.',
  sample: 'Sample Data',
  exportCsv: 'Export CSV',
  range: 'Date range',
  source: 'Source',
  allSources: 'All sources',
  stats: {
    visitors: 'Visitors',
    signups: 'Sign-Ups',
    visitRate: 'Visit to Sign-Up',
    bought: 'Sign-Ups That Bought',
    opened: 'Opened',
  },
  /** A phone's half-width tile holds this one on a line, as the mockup's phone frame does. */
  statsShort: { bought: 'Later Bought' },
  trend: 'Visits vs. Sign-Ups',
  series: { visits: 'Visits', signups: 'Sign-Ups' },
  funnel: 'Funnel',
  funnelSub: 'Visit to purchase',
  steps: { visit: 'Visits', signup: 'Sign-Ups', opened: 'Guide Opens or Downloads', purchase: 'Purchases' },
  startOfFunnel: 'Start of funnel',
  health: 'Tracking Health',
  bySkill: 'By Free Skill',
  sources: 'Sources by UTM',
  columns: {
    skill: 'Skill',
    visits: 'Visits',
    signups: 'Sign-Ups',
    rate: 'Conversion Rate',
    opened: 'Opened',
    followOn: 'Follow-On Purchases',
    source: 'utm_source',
    medium: 'utm_medium',
    campaign: 'utm_campaign',
    content: 'utm_content',
    conversion: 'Conversion',
    purchases: 'Purchases',
  },
  /** Sources by UTM's names for a missing tag, as the mockup (and GA) write them. */
  direct: DIRECT_SOURCE,
  none: '(none)',
  notSet: '(not set)',
  noSources: 'No visits or sign-ups in this range',
} as const;

const C = LEAD_MAGNETS_COPY;

export const RANGE_OPTIONS: { value: string; label: string }[] = LEAD_MAGNET_RANGES.map((r) => ({ value: String(r.days), label: r.label }));

export const rangeLabelOf = (days: LeadMagnetDays): string => LEAD_MAGNET_RANGES.find((r) => r.days === days)?.label ?? LEAD_MAGNET_RANGES[0].label;

/** "Nov 7 to Dec 6, 2026", or with both years when the range crosses one. Program-zone (CT) days. */
export function rangeText(r: Pick<LeadMagnetRange, 'from' | 'to'>): string {
  return r.from.slice(0, 4) === r.to.slice(0, 4) ? `${dayLabel(r.from)} to ${dayLabelLong(r.to)}` : `${dayLabelLong(r.from)} to ${dayLabelLong(r.to)}`;
}

/** The All Sources select: every source, then the range's own, busiest first; the chosen one kept even when it has none. */
export function sourceSelectOptions(options: readonly string[], chosen: LeadSourceFilter): { value: string; label: string }[] {
  const list = chosen !== null && !options.includes(chosen) ? [...options, chosen] : options;
  return [{ value: '', label: C.allSources }, ...list.map((o) => ({ value: o, label: o }))];
}

const count = (n: number): string => n.toLocaleString('en-US');
const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`;
/** A rate as a number from 0 to 100 for a bar, capped at 100; 0 when there is nothing to divide. */
const share = (n: number, of: number): number => (of > 0 ? Math.min(100, (n / of) * 100) : 0);

export interface LeadStatVM {
  key: string;
  label: string;
  /** The label on a phone, when the full one would take two lines. */
  short?: string;
  value: string;
  sub: string;
  tone: 'ok' | null;
}

export interface LeadTickVM {
  key: string;
  label: string;
  /** Where the day sits along the chart, 0 to 100. */
  at: number;
  align: 'start' | 'middle' | 'end';
  /** Shown on a phone too (the first and last day only, as the mockup). */
  phone: boolean;
}

export interface LeadTrendVM {
  sub: string;
  series: { key: 'visits' | 'signups'; label: string; total: string }[];
  /** SVG paths in a `CHART_W` × `CHART_H` box: the visits line, the area under it, and the sign-ups line. */
  visitsLine: string;
  visitsArea: string;
  signupsLine: string;
  /** The gridlines' heights in the same box. */
  grid: number[];
  ticks: LeadTickVM[];
  aria: string;
}

export interface LeadStepVM {
  key: string;
  label: string;
  value: string;
  /** The bar's width, 0 to 100, against the first step. */
  pct: number;
  /** "23.4% of visits", or "Start of funnel" for the first step. */
  note: string;
}

export interface LeadCheckVM {
  key: string;
  tone: 'ok' | 'warn' | 'info';
  name: string;
  detail: string;
}

export interface LeadTrackingVM {
  /** "3 need tags", or null when every link carries its three tags. */
  badge: string | null;
  items: LeadCheckVM[];
}

export interface LeadSkillVM {
  key: string;
  title: string;
  visits: string;
  visitsN: number;
  signups: string;
  signupsN: number;
  rate: string;
  rateN: number;
  opened: string;
  openedN: number;
  purchases: string;
  purchasesN: number;
}

export interface LeadSourceVM {
  key: string;
  source: string;
  medium: string;
  campaign: string;
  content: string;
  visits: string;
  visitsN: number;
  signups: string;
  signupsN: number;
  rate: string;
  rateN: number;
  purchases: string;
  purchasesN: number;
}

export interface LeadMagnetsVM {
  sample: boolean;
  stats: LeadStatVM[];
  trend: LeadTrendVM;
  steps: LeadStepVM[];
  overall: string;
  tracking: LeadTrackingVM;
  skills: LeadSkillVM[];
  sources: LeadSourceVM[];
}

// ---------------------------------------------------------------------------------------------------------------------
// The chart: one smooth line per series, the visits filled beneath
// ---------------------------------------------------------------------------------------------------------------------

export const CHART_W = 1000;
export const CHART_H = 200;
/** Headroom above the busiest day, so its peak never touches the top. */
const CHART_TOP = 14;

const r1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * A smooth path through the points that never overshoots them (monotone cubic, Fritsch and Carlson): a curve between two
 * equal days stays flat, so a quiet day never dips below zero.
 */
export function smoothPath(pts: readonly { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  const first = pts[0]!;
  if (pts.length === 1) return `M${r1(first.x)} ${r1(first.y)}`;
  const n = pts.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1]!.y - pts[i]!.y) / (pts[i + 1]!.x - pts[i]!.x));
  const m: number[] = pts.map((_, i) => (i === 0 ? d[0]! : i === n - 1 ? d[n - 2]! : d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  let out = `M${r1(first.x)} ${r1(first.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    const h = (q.x - p.x) / 3;
    out += ` C${r1(p.x + h)} ${r1(p.y + m[i]! * h)} ${r1(q.x - h)} ${r1(q.y - m[i + 1]! * h)} ${r1(q.x)} ${r1(q.y)}`;
  }
  return out;
}

function trendOf(r: LeadMagnetsReport): LeadTrendVM {
  const days = r.daily;
  const n = days.length;
  const top = Math.max(1, ...days.map((d) => Math.max(d.visits, d.signups)));
  const xAt = (i: number): number => (n > 1 ? (i / (n - 1)) * CHART_W : CHART_W / 2);
  const yAt = (v: number): number => CHART_H - (v / top) * (CHART_H - CHART_TOP);
  const visitsLine = smoothPath(days.map((d, i) => ({ x: xAt(i), y: yAt(d.visits) })));
  const signupsLine = smoothPath(days.map((d, i) => ({ x: xAt(i), y: yAt(d.signups) })));
  const visitsArea = n > 0 ? `${visitsLine} L${r1(xAt(n - 1))} ${CHART_H} L${r1(xAt(0))} ${CHART_H} Z` : '';
  const at = [...new Set([0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1])].filter((i) => i >= 0 && i < n);
  const ticks: LeadTickVM[] = at.map((i, k) => ({
    key: days[i]!.day,
    label: dayLabel(days[i]!.day),
    at: n > 1 ? (i / (n - 1)) * 100 : 50,
    align: k === 0 ? 'start' : k === at.length - 1 ? 'end' : 'middle',
    phone: k === 0 || k === at.length - 1,
  }));
  const busiest = (pick: (d: (typeof days)[number]) => number): string => {
    const max = Math.max(0, ...days.map(pick));
    const day = days.find((d) => pick(d) === max && max > 0);
    return day ? `, most on ${dayLabel(day.day)} (${count(max)})` : '';
  };
  const visits = r.totals.visits;
  const signups = r.totals.signups;
  return {
    sub: `Daily, Central Time · ${rangeText(r)}`,
    series: [
      { key: 'visits', label: C.series.visits, total: count(visits) },
      { key: 'signups', label: C.series.signups, total: count(signups) },
    ],
    visitsLine,
    visitsArea,
    signupsLine,
    grid: [1, 2, 3].map((k) => r1(CHART_TOP + ((CHART_H - CHART_TOP) * (k - 1)) / 3)),
    ticks,
    aria: `Visits and sign-ups per day, ${rangeText(r)}: ${plural(visits, 'visit', 'visits')}${busiest((d) => d.visits)}; ${plural(signups, 'sign-up', 'sign-ups')}${busiest((d) => d.signups)}.`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Tracking Health: each link missing a tag, by name, then how many are fully tagged
// ---------------------------------------------------------------------------------------------------------------------

/** How many links Tracking Health names, as the mockup does; the CSV has the rest. */
export const LINKS_SHOWN = 3;

/** "AI Brain Setup · instagram / story", or, with no tags, where the visits came from. */
export const linkName = (l: LeadLinkIssue): string => {
  const tags = [l.utmSource, l.utmMedium, l.utmCampaign].filter((t): t is string => t !== null);
  const where = tags.length > 0 ? tags.join(' / ') : l.src !== null ? `src=${l.src}` : (l.referrer ?? 'No referrer');
  return `${l.title} · ${where}`;
};

/** "No UTM tags", "Missing utm_campaign", "Missing utm_medium and utm_campaign". */
export const linkMissing = (l: LeadLinkIssue): string => (l.missing.length === 3 ? 'No UTM tags' : `Missing ${l.missing.join(' and ')}`);

function trackingOf(r: LeadMagnetsReport, now: number): LeadTrackingVM {
  const t = r.tracking;
  const need = t.links - t.fullyTagged;
  const items: LeadCheckVM[] = [];
  const quiet = leadHealthChecks(r, now).find((c) => c.key === 'visits')?.tone === 'warn';
  if (r.health.lastVisitAt === null) items.push({ key: 'none', tone: 'warn', name: 'No visits recorded yet', detail: 'Each of the five pages records a visit when it opens.' });
  else if (quiet) items.push({ key: 'quiet', tone: 'warn', name: 'Visit tracking', detail: `No visit since ${adminStamp(r.health.lastVisitAt)}.` });
  for (const l of t.issues.slice(0, LINKS_SHOWN)) {
    items.push({
      key: JSON.stringify([l.page, l.utmSource, l.utmMedium, l.utmCampaign, l.referrer, l.src]),
      tone: 'warn',
      name: linkName(l),
      detail: `${linkMissing(l)} · ${plural(l.visits, 'visit', 'visits')}`,
    });
  }
  if (t.links > 0) {
    const more = need - Math.min(need, LINKS_SHOWN);
    items.push({
      key: 'tagged',
      tone: 'ok',
      name: `${count(t.fullyTagged)} of ${plural(t.links, 'link', 'links')} fully tagged`,
      detail: `${more > 0 ? `${plural(more, 'more link needs', 'more links need')} tags (in the CSV). ` : ''}Visits from untagged links are counted under ${DIRECT_SOURCE}.`,
    });
  } else if (r.health.lastVisitAt !== null && !quiet) {
    items.push({ key: 'empty', tone: 'info', name: 'No visits in this range', detail: `Last visit ${adminStamp(r.health.lastVisitAt)}.` });
  }
  return { badge: need > 0 ? `${count(need)} ${need === 1 ? 'needs' : 'need'} tags` : null, items };
}

// ---------------------------------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------------------------------

const tagKey = (t: UtmTags): string => JSON.stringify([t.utmSource, t.utmMedium, t.utmCampaign, t.utmContent]);

export function leadMagnetsVM(r: LeadMagnetsReport, now: number): LeadMagnetsVM {
  const t = r.totals;
  const stats: LeadStatVM[] = [
    { key: 'visitors', label: C.stats.visitors, value: count(t.visits), sub: plural(t.visitors, 'unique browser', 'unique browsers'), tone: null },
    { key: 'signups', label: C.stats.signups, value: count(t.signups), sub: `Across ${LEAD_MAGNETS.length} free skills`, tone: null },
    { key: 'visitRate', label: C.stats.visitRate, value: pct(t.signups, t.visits), sub: 'Conversion rate', tone: null },
    { key: 'bought', label: C.stats.bought, short: C.statsShort.bought, value: count(t.purchases), sub: `${usdWhole(t.revenueCents)} revenue`, tone: t.revenueCents > 0 ? 'ok' : null },
    { key: 'opened', label: C.stats.opened, value: count(t.opened), sub: t.signups > 0 ? `${pct(t.opened, t.signups)} of sign-ups` : 'Guide opened or downloaded', tone: null },
  ];

  const stepCounts = [
    { key: 'visit', label: C.steps.visit, n: t.visits, note: C.startOfFunnel },
    { key: 'signup', label: C.steps.signup, n: t.signups, note: `${pct(t.signups, t.visits)} of visits` },
    { key: 'opened', label: C.steps.opened, n: t.opened, note: `${pct(t.opened, t.signups)} of sign-ups` },
    { key: 'purchase', label: C.steps.purchase, n: t.purchases, note: `${pct(t.purchases, t.people)} of people who signed up` },
  ];
  const top = Math.max(0, ...stepCounts.map((s) => s.n));
  const steps: LeadStepVM[] = stepCounts.map((s) => ({ key: s.key, label: s.label, value: count(s.n), pct: share(s.n, top), note: s.note }));

  return {
    sample: r.sample,
    stats,
    trend: trendOf(r),
    steps,
    overall: t.visits > 0 ? `Overall: ${pct(t.purchases, t.visits)} of visits end in a purchase.` : 'Overall: no visits in this range yet.',
    tracking: trackingOf(r, now),
    skills: r.skills.map((s) => ({
      key: s.page,
      title: s.title,
      visits: count(s.visits),
      visitsN: s.visits,
      signups: count(s.signups),
      signupsN: s.signups,
      rate: pct(s.signups, s.visits),
      rateN: share(s.signups, s.visits),
      opened: count(s.opened),
      openedN: s.opened,
      purchases: count(s.purchases),
      purchasesN: s.purchases,
    })),
    sources: r.sources.map((s) => {
      const untagged = s.utmSource === null && s.utmMedium === null && s.utmCampaign === null && s.utmContent === null;
      return {
        key: tagKey(s),
        source: s.utmSource ?? (untagged ? C.direct : C.notSet),
        medium: s.utmMedium ?? (untagged ? C.none : C.notSet),
        campaign: s.utmCampaign ?? C.notSet,
        content: s.utmContent ?? C.notSet,
        visits: count(s.visits),
        visitsN: s.visits,
        signups: count(s.signups),
        signupsN: s.signups,
        rate: pct(s.signups, s.visits),
        rateN: share(s.signups, s.visits),
        purchases: count(s.purchases),
        purchasesN: s.purchases,
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Export CSV: built in the browser from the report already on the page (no request)
// ---------------------------------------------------------------------------------------------------------------------

/** A rate as a number to one decimal for a spreadsheet, or empty when there is nothing to divide. */
const rateCell = (n: number, of: number): number | '' => (of > 0 ? Math.round((n / of) * 1000) / 10 : '');
const dollars = (cents: number): string => (cents / 100).toFixed(2);

/**
 * The page's figures as one CSV: the range and filter, the summary, every day, every skill, every source and every link
 * missing a tag. Through `toCsv`, so a tag someone typed into a link (`=…`, `+…`) can never run as a spreadsheet formula.
 */
export function leadMagnetsCsv(r: LeadMagnetsReport): { csv: string; filename: string } {
  const t = r.totals;
  const unlisted = r.tracking.links - r.tracking.fullyTagged - r.tracking.issues.length;
  const rows: (string | number)[][] = [
    ['Lead Magnets'],
    ['Range', `${r.from} to ${r.to}`, 'Central Time'],
    ['Source', r.source ?? C.allSources],
    ...(r.sample ? [['Sample data', 'Made-up figures (the fixture build, or seed rows in the database)']] : []),
    [],
    ['Summary'],
    ['Metric', 'Value'],
    ['Visits', t.visits],
    ['Unique browsers', t.visitors],
    ['Sign-ups', t.signups],
    ['People who signed up', t.people],
    ['Visit to sign-up (%)', rateCell(t.signups, t.visits)],
    ['Opened', t.opened],
    ['Sign-ups that bought', t.purchases],
    ['Revenue (USD)', dollars(t.revenueCents)],
    [],
    ['Daily'],
    ['Day', 'Visits', 'Sign-ups'],
    ...r.daily.map((d) => [d.day, d.visits, d.signups]),
    [],
    ['By free skill'],
    ['Skill', 'Page', 'Visits', 'Unique browsers', 'Sign-ups', 'Visit to sign-up (%)', 'Opened', 'Follow-on purchases', 'Revenue (USD)'],
    ...r.skills.map((s) => [s.title, `/${s.page}`, s.visits, s.visitors, s.signups, rateCell(s.signups, s.visits), s.opened, s.purchases, dollars(s.revenueCents)]),
    [],
    ['Sources by UTM'],
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'Visits', 'Unique browsers', 'Sign-ups', 'Visit to sign-up (%)', 'Opened', 'Purchases', 'Revenue (USD)'],
    ...r.sources.map((s) => [s.utmSource ?? '', s.utmMedium ?? '', s.utmCampaign ?? '', s.utmContent ?? '', s.visits, s.visitors, s.signups, rateCell(s.signups, s.visits), s.opened, s.purchases, dollars(s.revenueCents)]),
    [],
    ['Links missing tags'],
    ['Page', 'utm_source', 'utm_medium', 'utm_campaign', 'Referrer', 'src', 'Missing', 'Visits'],
    ...r.tracking.issues.map((l) => [`/${l.page}`, l.utmSource ?? '', l.utmMedium ?? '', l.utmCampaign ?? '', l.referrer ?? '', l.src ?? '', l.missing.join(' '), l.visits]),
    ...(unlisted > 0 ? [[`${plural(unlisted, 'more link', 'more links')} with fewer visits not listed`]] : []),
    [],
    ['Notes'],
    ['Opened', 'Sounds Like You opens on its own page, so each of its sign-ups counts as opened.'],
    ['Test accounts', `Left out: ${plural(r.health.testSignups, 'sign-up', 'sign-ups')} and ${plural(r.health.testVisits, 'visit', 'visits')} by test accounts.`],
  ];
  const tail = r.source === null ? '' : `-${r.source === DIRECT_SOURCE ? 'direct' : r.source}`;
  return { csv: toCsv(rows), filename: `lead-magnets-${r.from}-to-${r.to}${tail}.csv` };
}
