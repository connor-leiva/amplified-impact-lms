// D-290: Revenue › Lead Magnets' words and figures, from `GET /api/console/lead-magnets` (`LeadMagnetsReport`, counted by
// `@ai/core/lead-magnets`). Every figure is first-party and counted by the API; nothing is estimated. Labels are Title
// Case and descriptions sentence case, as on the Revenue pages beside it; every time goes through `adminStamp`.
import { adminDate, adminStamp, dayLabel } from '@ai/core';
import { LEAD_MAGNET_RANGES, leadHealthChecks, pct } from '@ai/core/lead-magnets';
import type { LeadHealthCheck, LeadMagnetDays, LeadMagnetsReport } from '@ai/core/lead-magnets';
import type { UtmTags } from '@ai/core/lead-attribution';

export const LEAD_MAGNETS_COPY = {
  title: 'Lead Magnets',
  description: 'Visits, sign-ups, opens and purchases for the five free skills, from our own records. Test accounts are left out.',
  range: 'Range',
  sample: 'Sample Data',
  stats: {
    visits: 'Visits',
    signups: 'Sign-Ups',
    visitRate: 'Visit to Sign-Up',
    opened: 'Opened',
    purchases: 'Purchases',
    paidRate: 'Sign-Up to Paid',
  },
  trend: 'Visits and Sign-Ups per Day',
  visitsChart: 'Visits',
  signupsChart: 'Sign-Ups',
  funnel: 'Funnel',
  steps: { visit: 'Visit', signup: 'Sign-Up', opened: 'Guide Open or Download', purchase: 'Purchase' },
  bySkill: 'By Skill',
  sources: 'Sources by UTM',
  health: 'Tracking Health',
  columns: {
    skill: 'Skill',
    visits: 'Visits',
    signups: 'Sign-Ups',
    rate: 'Visit to Sign-Up',
    opened: 'Opened',
    purchases: 'Purchases',
    paidRate: 'Sign-Up to Paid',
    source: 'Source',
    medium: 'Medium',
    campaign: 'Campaign',
    content: 'Content',
  },
  untagged: 'Direct or Untagged',
  noTag: '–',
  noSources: 'No visits or sign-ups in this range',
  notes: {
    opens: 'Sounds Like You opens on its own page as soon as someone signs up, so each of its sign-ups counts as opened.',
    purchases: 'Purchases count people who paid for a plan or a skill after signing up. Someone who signed up for two skills counts under each in By Skill.',
    sources: 'Visits are split by their own tags; sign-ups, opens and purchases by the first touch on record for that sign-up.',
  },
  checks: {
    visits: 'Visit Tracking',
    tagged: 'UTM Tags on Visits',
    linked: 'Sign-Ups Matched to a Visit',
    firstTouch: 'Sign-Ups With a First Touch',
    tests: 'Test Accounts Left Out',
  },
  tones: { ok: 'Healthy', warn: 'Check', info: 'No Data' },
  /** The test-account row reports a count, not a state. */
  excluded: 'Excluded',
} as const;

const C = LEAD_MAGNETS_COPY;

export const RANGE_OPTIONS: { value: string; label: string }[] = LEAD_MAGNET_RANGES.map((r) => ({ value: String(r.days), label: r.label }));

export const rangeLabelOf = (days: LeadMagnetDays): string => LEAD_MAGNET_RANGES.find((r) => r.days === days)?.label ?? LEAD_MAGNET_RANGES[0].label;

const count = (n: number): string => n.toLocaleString('en-US');
const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`;

export interface LeadStatVM {
  key: string;
  label: string;
  value: string;
  sub: string;
}

export interface LeadBarVM {
  key: string;
  pct: number;
  low: boolean;
}

export interface LeadChartVM {
  label: string;
  total: string;
  bars: LeadBarVM[];
  aria: string;
}

export interface LeadStepVM {
  key: string;
  label: string;
  value: string;
  pct: number;
  /** "40% of visits": this step as a share of the one before it, or null for the first. */
  note: string | null;
}

export interface LeadSkillVM {
  key: string;
  title: string;
  visits: string;
  visitsN: number;
  signups: string;
  signupsN: number;
  rate: string;
  opened: string;
  openedN: number;
  purchases: string;
  purchasesN: number;
  paidRate: string;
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
  purchases: string;
  purchasesN: number;
}

export interface LeadCheckVM {
  key: string;
  label: string;
  tone: 'ok' | 'warn' | 'info';
  toneLabel: string;
  detail: string;
}

export interface LeadMagnetsVM {
  sample: boolean;
  range: string;
  stats: LeadStatVM[];
  visits: LeadChartVM;
  signups: LeadChartVM;
  first: string;
  last: string;
  steps: LeadStepVM[];
  skills: LeadSkillVM[];
  sources: LeadSourceVM[];
  checks: LeadCheckVM[];
  /** Under Tracking Health's title: when visits began to be counted. */
  since: string;
}

function chart(label: string, days: readonly { day: string; n: number }[], noun: [string, string]): LeadChartVM {
  const max = Math.max(0, ...days.map((d) => d.n));
  const total = days.reduce((a, d) => a + d.n, 0);
  const busiest = days.find((d) => d.n === max && max > 0);
  const first = days[0] ? dayLabel(days[0].day) : '';
  const last = days.at(-1) ? dayLabel(days.at(-1)!.day) : '';
  return {
    label,
    total: count(total),
    // An empty day still shows a sliver, so the axis reads as days rather than as a gap.
    bars: days.map((d) => ({ key: d.day, pct: max > 0 ? Math.max(2, Math.round((d.n / max) * 100)) : 2, low: d.n === 0 })),
    aria: `${label} per day, ${first} to ${last}: ${plural(total, noun[0], noun[1])} in all${busiest ? `, most on ${dayLabel(busiest.day)} (${count(max)})` : ''}.`,
  };
}

const tag = (v: string | null): string => v ?? C.noTag;
const tagKey = (t: UtmTags): string => [t.utmSource, t.utmMedium, t.utmCampaign, t.utmContent].map((v) => v ?? '').join('|');

function checkDetail(c: LeadHealthCheck, r: LeadMagnetsReport): string {
  const h = r.health;
  switch (c.key) {
    case 'visits':
      if (h.lastVisitAt === null) return 'No visits recorded yet.';
      return c.tone === 'ok' ? `Last visit ${adminStamp(h.lastVisitAt)}.` : `No visit since ${adminStamp(h.lastVisitAt)}.`;
    case 'tagged':
      return c.of > 0 ? `${pct(c.count, c.of)} of visits carry a UTM tag (${count(c.count)} of ${count(c.of)}).` : 'No visits in this range.';
    case 'linked':
      return c.of > 0 ? `${pct(c.count, c.of)} of sign-ups came from a browser whose visit was recorded (${count(c.count)} of ${count(c.of)}).` : 'No sign-ups in this range.';
    case 'firstTouch':
      return c.of > 0 ? `${pct(c.count, c.of)} of sign-ups have UTM tags on record (${count(c.count)} of ${count(c.of)}).` : 'No sign-ups in this range.';
    case 'tests':
      return `${plural(h.testSignups, 'sign-up', 'sign-ups')} and ${plural(h.testVisits, 'visit', 'visits')} in this range.`;
  }
}

export function leadMagnetsVM(r: LeadMagnetsReport, now: number): LeadMagnetsVM {
  const t = r.totals;
  const stats: LeadStatVM[] = [
    { key: 'visits', label: C.stats.visits, value: count(t.visits), sub: plural(t.visitors, 'browser', 'browsers') },
    { key: 'signups', label: C.stats.signups, value: count(t.signups), sub: plural(t.people, 'person', 'people') },
    { key: 'visitRate', label: C.stats.visitRate, value: pct(t.signups, t.visits), sub: 'Sign-ups ÷ visits' },
    { key: 'opened', label: C.stats.opened, value: count(t.opened), sub: `${pct(t.opened, t.signups)} of sign-ups` },
    { key: 'purchases', label: C.stats.purchases, value: count(t.purchases), sub: 'People who paid after signing up' },
    { key: 'paidRate', label: C.stats.paidRate, value: pct(t.purchases, t.people), sub: `${count(t.purchases)} of ${plural(t.people, 'person', 'people')}` },
  ];

  const stepCounts = [
    { key: 'visit', label: C.steps.visit, n: t.visits, of: '' },
    { key: 'signup', label: C.steps.signup, n: t.signups, of: 'visits' },
    { key: 'opened', label: C.steps.opened, n: t.opened, of: 'sign-ups' },
    { key: 'purchase', label: C.steps.purchase, n: t.purchases, of: 'people who signed up' },
  ];
  const top = Math.max(0, ...stepCounts.map((s) => s.n));
  const steps: LeadStepVM[] = stepCounts.map((s, i) => {
    const before = i === 3 ? t.people : (stepCounts[i - 1]?.n ?? 0);
    return {
      key: s.key,
      label: s.label,
      value: count(s.n),
      pct: top > 0 ? Math.round((s.n / top) * 100) : 0,
      note: i === 0 ? null : `${pct(s.n, before)} of ${s.of}`,
    };
  });

  const checks: LeadCheckVM[] = leadHealthChecks(r, now).map((c) => ({
    key: c.key,
    label: C.checks[c.key],
    tone: c.tone,
    toneLabel: c.key === 'tests' ? C.excluded : C.tones[c.tone],
    detail: checkDetail(c, r),
  }));

  return {
    sample: r.sample,
    range: `${dayLabel(r.from)} to ${dayLabel(r.to)}, Central Time`,
    stats,
    visits: chart(C.visitsChart, r.daily.map((d) => ({ day: d.day, n: d.visits })), ['visit', 'visits']),
    signups: chart(C.signupsChart, r.daily.map((d) => ({ day: d.day, n: d.signups })), ['sign-up', 'sign-ups']),
    first: r.daily[0] ? dayLabel(r.daily[0].day) : '',
    last: r.daily.at(-1) ? dayLabel(r.daily.at(-1)!.day) : '',
    steps,
    skills: r.skills.map((s) => ({
      key: s.page,
      title: s.title,
      visits: count(s.visits),
      visitsN: s.visits,
      signups: count(s.signups),
      signupsN: s.signups,
      rate: pct(s.signups, s.visits),
      opened: count(s.opened),
      openedN: s.opened,
      purchases: count(s.purchases),
      purchasesN: s.purchases,
      paidRate: pct(s.purchases, s.signups),
    })),
    sources: r.sources.map((s) => {
      const untagged = s.utmSource === null && s.utmMedium === null && s.utmCampaign === null && s.utmContent === null;
      return {
        key: tagKey(s),
        source: untagged ? C.untagged : tag(s.utmSource),
        medium: tag(s.utmMedium),
        campaign: tag(s.utmCampaign),
        content: tag(s.utmContent),
        visits: count(s.visits),
        visitsN: s.visits,
        signups: count(s.signups),
        signupsN: s.signups,
        rate: pct(s.signups, s.visits),
        purchases: count(s.purchases),
        purchasesN: s.purchases,
      };
    }),
    checks,
    since: r.health.trackingSince === null ? 'No visits recorded yet' : `Visits counted from ${adminDate(r.health.trackingSince)}`,
  };
}
