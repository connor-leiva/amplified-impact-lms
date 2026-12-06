// D-291: Revenue › Lead Magnets' words and figures, as the approved mockup lays them out. Labels Title Case, descriptions
// sentence case; a rate to one decimal, or "–" with nothing to divide; untagged traffic named "(direct)"; every Tracking
// Health line in words beside its dot, never colour alone; "Sample Data" only for the fixture's figures; and the CSV built
// from the report on the page, safe to open in a spreadsheet.
import { describe, expect, it } from 'vitest';
import { DIRECT_SOURCE, leadMagnetRange, leadMagnetsReport, sampleLeadMagnetsReport } from '@ai/core/lead-magnets';
import type { LeadHealthRows, LeadMagnetsReport, LeadSignupRow, LeadVisitCounts } from '@ai/core/lead-magnets';
import { NO_TAGS } from '@ai/core/lead-attribution';
import { CHART_H, LEAD_MAGNETS_COPY, RANGE_OPTIONS, leadMagnetsCsv, leadMagnetsVM, rangeLabelOf, rangeText, smoothPath, sourceSelectOptions } from './leadMagnets.vm';

// 2026-12-06 10:00 CT (16:00 UTC).
const NOW = Date.UTC(2026, 11, 6, 16, 0, 0);
const range = leadMagnetRange(30, NOW);

const IG = { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-brain', utmContent: null };
const visits: LeadVisitCounts = {
  byDayPage: [
    { day: '2026-12-01', page: 'ai-brain-setup', visits: 6 },
    { day: '2026-12-02', page: 'perfect-week', visits: 4 },
  ],
  visitorsByPage: [
    { page: 'ai-brain-setup', visitors: 5 },
    { page: 'perfect-week', visitors: 3 },
  ],
  visitors: 8,
  tagged: 6,
  bySource: [
    { ...IG, visits: 6, visitors: 5 },
    { ...NO_TAGS, visits: 4, visitors: 3 },
  ],
  byLink: [
    { page: 'ai-brain-setup', utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-brain', referrer: null, src: null, visits: 6 },
    { page: 'perfect-week', utmSource: null, utmMedium: null, utmCampaign: null, referrer: 'l.instagram.com', src: null, visits: 3 },
    { page: 'perfect-week', utmSource: 'instagram', utmMedium: 'story', utmCampaign: null, referrer: null, src: null, visits: 1 },
  ],
};
const signup = (person: string, page: string, over: Partial<LeadSignupRow> = {}): LeadSignupRow => ({
  person,
  page,
  day: '2026-12-01',
  ...NO_TAGS,
  linked: true,
  opened: false,
  purchased: false,
  revenueCents: 0,
  ...over,
});
const signups: LeadSignupRow[] = [
  signup('a', 'ai-brain-setup', { ...IG, opened: true, purchased: true, revenueCents: 3_700 }),
  signup('b', 'ai-brain-setup', { ...IG }),
  signup('c', 'perfect-week', { day: '2026-12-02', linked: false }),
];
const health: LeadHealthRows = { trackingSince: NOW - 10 * 86_400_000, lastVisitAt: NOW - 3_600_000, lastSignupAt: NOW - 7_200_000, testSignups: 2, testVisits: 5 };
const report: LeadMagnetsReport = leadMagnetsReport(range, visits, signups, health, NOW);

describe('leadMagnetsVM', () => {
  const vm = leadMagnetsVM(report, NOW);

  it('gives the five figures the mockup’s slots, Title Case labels and real counts (Opened where ManyChat was)', () => {
    expect(vm.stats.map((s) => [s.label, s.value, s.sub])).toEqual([
      ['Visitors', '10', '8 unique browsers'],
      ['Sign-Ups', '3', 'Across 5 free skills'],
      ['Visit to Sign-Up', '30.0%', 'Conversion rate'],
      ['Sign-Ups That Bought', '1', '$37 revenue'],
      ['Opened', '1', '33.3% of sign-ups'],
    ]);
    expect(vm.stats.find((s) => s.key === 'bought')?.tone).toBe('ok');
  });

  it('draws the funnel in order, each step a share of the one before it, and the overall rate under it', () => {
    expect(vm.steps.map((s) => [s.label, s.value, s.note])).toEqual([
      ['Visits', '10', 'Start of funnel'],
      ['Sign-Ups', '3', '30.0% of visits'],
      ['Guide Opens or Downloads', '1', '33.3% of sign-ups'],
      ['Purchases', '1', '33.3% of people who signed up'],
    ]);
    expect(vm.steps.map((s) => s.pct)).toEqual([100, 30, 10, 10]);
    expect(vm.overall).toBe('Overall: 10.0% of visits end in a purchase.');
  });

  it('names each link that is missing a tag, busiest first, with a badge, then how many are fully tagged', () => {
    expect(vm.tracking.badge).toBe('2 need tags');
    expect(vm.tracking.items.map((c) => [c.tone, c.name, c.detail])).toEqual([
      ['warn', 'Perfect Week · l.instagram.com', 'No UTM tags · 3 visits'],
      ['warn', 'Perfect Week · instagram / story', 'Missing utm_campaign · 1 visit'],
      ['ok', '1 of 3 links fully tagged', 'Visits from untagged links are counted under (direct).'],
    ]);
  });

  it('names the three busiest links missing a tag, as the mockup does, and counts the rest (the CSV lists them)', () => {
    const untagged = (page: string, referrer: string, n: number) => ({ page, utmSource: null, utmMedium: null, utmCampaign: null, referrer, src: null, visits: n });
    const many = leadMagnetsVM(
      leadMagnetsReport(range, { ...visits, byLink: [...(visits.byLink ?? []), untagged('voice-profile', 'a.example', 9), untagged('ai-brain-setup', 'b.example', 8), untagged('ai-brain-tuneup', 'c.example', 7)] }, signups, health, NOW),
      NOW,
    );
    expect(many.tracking.badge).toBe('5 need tags');
    expect(many.tracking.items.map((c) => c.name)).toEqual(['Sounds Like You: Your AI Voice Profile · a.example', 'AI Brain Setup · b.example', 'AI Brain Tune-Up · c.example', '1 of 6 links fully tagged']);
    expect(many.tracking.items.at(-1)?.detail).toBe('2 more links need tags (in the CSV). Visits from untagged links are counted under (direct).');
  });

  it('gives a phone the shorter tile label where the full one would wrap', () => {
    expect(vm.stats.find((s) => s.key === 'bought')).toMatchObject({ label: 'Sign-Ups That Bought', short: 'Later Bought' });
    expect(vm.stats.filter((s) => s.short).map((s) => s.key)).toEqual(['bought']);
  });

  it('says when visits have stopped', () => {
    const quiet = leadMagnetsVM(leadMagnetsReport(range, visits, signups, { ...health, lastVisitAt: NOW - 3 * 86_400_000 }, NOW), NOW);
    expect(quiet.tracking.items[0]).toMatchObject({ tone: 'warn', name: 'Visit tracking' });
    expect(quiet.tracking.items[0]?.detail).toMatch(/^No visit since Dec 3, .+ CT\.$/);
  });

  it('lists all five skills with the conversion bar’s share, and reads a rate it cannot divide as a dash', () => {
    expect(vm.skills).toHaveLength(5);
    expect(vm.skills.find((s) => s.key === 'ai-brain-setup')).toMatchObject({ title: 'AI Brain Setup', visits: '6', signups: '2', rate: '33.3%', opened: '1', purchases: '1' });
    expect(vm.skills.find((s) => s.key === 'ai-brain-setup')?.rateN).toBeCloseTo(33.33, 1);
    expect(vm.skills.find((s) => s.key === 'ai-brain-tuneup')).toMatchObject({ visits: '0', signups: '0', rate: '–', rateN: 0 });
  });

  it('names untagged traffic as the mockup does: (direct), (none), (not set)', () => {
    expect(vm.sources.find((s) => s.source === DIRECT_SOURCE)).toMatchObject({ medium: '(none)', campaign: '(not set)', content: '(not set)', visits: '4', signups: '1', rate: '25.0%' });
    expect(vm.sources.find((s) => s.source === 'instagram')).toMatchObject({ medium: 'dm', campaign: 'free-brain', content: '(not set)', visits: '6', signups: '2', purchases: '1' });
  });

  it('draws both series as smooth lines in one chart, labels four days (two on a phone) and describes it for a screen reader', () => {
    expect(vm.trend.sub).toBe('Daily, Central Time · Nov 7 to Dec 6, 2026');
    expect(vm.trend.series).toEqual([
      { key: 'visits', label: 'Visits', total: '10' },
      { key: 'signups', label: 'Sign-Ups', total: '3' },
    ]);
    expect(vm.trend.ticks.map((t) => [t.label, t.align, t.phone])).toEqual([
      ['Nov 7', 'start', true],
      ['Nov 17', 'middle', false],
      ['Nov 26', 'middle', false],
      ['Dec 6', 'end', true],
    ]);
    expect(vm.trend.aria).toBe('Visits and sign-ups per day, Nov 7 to Dec 6, 2026: 10 visits, most on Dec 1 (6); 3 sign-ups, most on Dec 1 (2).');
    for (const d of [vm.trend.visitsLine, vm.trend.signupsLine]) {
      expect(d).toMatch(/^M0 200 C/);
      // Never below the baseline, never above the top.
      const ys = [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      expect(Math.max(...ys)).toBeLessThanOrEqual(CHART_H);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    }
    expect(vm.trend.visitsArea.endsWith(`L1000 ${CHART_H} L0 ${CHART_H} Z`)).toBe(true);
  });

  it('shows Sample Data only for the fixture’s figures', () => {
    expect(vm.sample).toBe(false);
    expect(leadMagnetsVM(sampleLeadMagnetsReport(range, NOW), NOW).sample).toBe(true);
  });

  it('reads zeros honestly, and warns in words when nothing has been recorded', () => {
    const empty = leadMagnetsVM(
      leadMagnetsReport(range, { byDayPage: [], visitorsByPage: [], visitors: 0, tagged: 0, bySource: [] }, [], { trackingSince: null, lastVisitAt: null, lastSignupAt: null, testSignups: 0, testVisits: 0 }, NOW),
      NOW,
    );
    expect(empty.stats.map((s) => [s.value, s.sub])).toEqual([
      ['0', '0 unique browsers'],
      ['0', 'Across 5 free skills'],
      ['–', 'Conversion rate'],
      ['0', '$0 revenue'],
      ['0', 'Guide opened or downloaded'],
    ]);
    expect(empty.tracking).toEqual({ badge: null, items: [{ key: 'none', tone: 'warn', name: 'No visits recorded yet', detail: 'Each of the five pages records a visit when it opens.' }] });
    expect(empty.overall).toBe('Overall: no visits in this range yet.');
    expect(empty.sources).toEqual([]);
  });
});

describe('smoothPath', () => {
  it('stays flat between two equal days, so a quiet stretch never dips', () => {
    expect(smoothPath([])).toBe('');
    expect(smoothPath([{ x: 0, y: 5 }])).toBe('M0 5');
    expect(smoothPath([{ x: 0, y: 100 }, { x: 30, y: 100 }, { x: 60, y: 40 }])).toBe('M0 100 C10 100 20 100 30 100 C40 100 50 60 60 40');
  });
});

describe('the filters', () => {
  it('offers the last 30, 7 and 90 days, 30 first, and shows the range as dates', () => {
    expect(RANGE_OPTIONS).toEqual([
      { value: '30', label: 'Last 30 days' },
      { value: '7', label: 'Last 7 days' },
      { value: '90', label: 'Last 90 days' },
    ]);
    expect(rangeLabelOf(90)).toBe('Last 90 days');
    expect(rangeText(range)).toBe('Nov 7 to Dec 6, 2026');
    expect(rangeText({ from: '2026-12-20', to: '2027-01-05' })).toBe('Dec 20, 2026 to Jan 5, 2027');
  });

  it('lists All sources first, then the range’s own, and keeps a chosen source that has none', () => {
    expect(sourceSelectOptions(['instagram', DIRECT_SOURCE], null)).toEqual([
      { value: '', label: LEAD_MAGNETS_COPY.allSources },
      { value: 'instagram', label: 'instagram' },
      { value: DIRECT_SOURCE, label: DIRECT_SOURCE },
    ]);
    expect(sourceSelectOptions(['instagram'], 'facebook').map((o) => o.value)).toEqual(['', 'instagram', 'facebook']);
  });
});

describe('Export CSV', () => {
  it('builds one file from the report on the page: range, filter, summary, days, skills, sources and links', () => {
    const { csv, filename } = leadMagnetsCsv(report);
    expect(filename).toBe('lead-magnets-2026-11-07-to-2026-12-06.csv');
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('"Lead Magnets"');
    expect(lines).toContain('"Range","2026-11-07 to 2026-12-06","Central Time"');
    expect(lines).toContain('"Source","All sources"');
    expect(lines).toContain('"Visit to sign-up (%)","30"');
    expect(lines).toContain('"Revenue (USD)","37.00"');
    expect(lines).toContain('"2026-12-01","6","2"');
    expect(lines).toContain('"AI Brain Setup","/ai-brain-setup","6","5","2","33.3","1","1","37.00"');
    expect(lines).toContain('"","","","","4","3","1","25","0","0","0.00"');
    expect(lines).toContain('"/perfect-week","","","","l.instagram.com","","utm_source utm_medium utm_campaign","3"');
    expect(lines).toContain('"Test accounts","Left out: 2 sign-ups and 5 visits by test accounts."');
    expect(lines).toContain('"Opened","Sounds Like You opens on its own page, so each of its sign-ups counts as opened."');
    expect(csv).not.toContain('not listed');
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('names the file after the source, and never lets a tag run as a spreadsheet formula', () => {
    const risky = leadMagnetsReport(range, { ...visits, bySource: [{ ...NO_TAGS, utmSource: 'instagram', utmCampaign: '-cmd', visits: 1, visitors: 1 }] }, [], health, NOW, false, { source: 'instagram' });
    const { csv, filename } = leadMagnetsCsv(risky);
    expect(filename).toBe('lead-magnets-2026-11-07-to-2026-12-06-instagram.csv');
    expect(csv).toContain(`"instagram","","'-cmd",""`);
    expect(leadMagnetsCsv({ ...risky, source: DIRECT_SOURCE }).filename).toBe('lead-magnets-2026-11-07-to-2026-12-06-direct.csv');
  });
});
