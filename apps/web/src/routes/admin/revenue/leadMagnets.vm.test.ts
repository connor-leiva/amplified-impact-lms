// D-290: Revenue › Lead Magnets' words and figures. Labels Title Case, descriptions sentence case; a rate with nothing
// to divide reads "–"; a source with no tags reads "Direct or Untagged"; every health check carries a text label, never
// colour alone; and "Sample Data" shows only for the fixture's figures.
import { describe, expect, it } from 'vitest';
import { leadMagnetRange, leadMagnetsReport, sampleLeadMagnetsReport } from '@ai/core/lead-magnets';
import type { LeadHealthRows, LeadSignupRow, LeadVisitCounts } from '@ai/core/lead-magnets';
import { NO_TAGS } from '@ai/core/lead-attribution';
import { LEAD_MAGNETS_COPY, RANGE_OPTIONS, leadMagnetsVM, rangeLabelOf } from './leadMagnets.vm';

// 2026-12-06 10:00 CT (16:00 UTC).
const NOW = Date.UTC(2026, 11, 6, 16, 0, 0);
const range = leadMagnetRange(30, NOW);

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
    { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-brain', utmContent: null, visits: 6, visitors: 5 },
    { ...NO_TAGS, visits: 4, visitors: 3 },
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
  ...over,
});
const signups: LeadSignupRow[] = [
  signup('a', 'ai-brain-setup', { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-brain', opened: true, purchased: true }),
  signup('b', 'ai-brain-setup', { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-brain' }),
  signup('c', 'perfect-week', { day: '2026-12-02', linked: false }),
];
const health: LeadHealthRows = { trackingSince: NOW - 10 * 86_400_000, lastVisitAt: NOW - 3_600_000, lastSignupAt: NOW - 7_200_000, testSignups: 2, testVisits: 5 };

describe('leadMagnetsVM', () => {
  const vm = leadMagnetsVM(leadMagnetsReport(range, visits, signups, health, NOW), NOW);

  it('gives the six figures their Title Case labels and counts', () => {
    expect(vm.stats.map((s) => [s.label, s.value])).toEqual([
      ['Visits', '10'],
      ['Sign-Ups', '3'],
      ['Visit to Sign-Up', '30%'],
      ['Opened', '1'],
      ['Purchases', '1'],
      ['Sign-Up to Paid', '33%'],
    ]);
    expect(vm.stats[0]?.sub).toBe('8 browsers');
    expect(vm.stats[1]?.sub).toBe('3 people');
  });

  it('draws the funnel in order, each step as a share of the one before it', () => {
    expect(vm.steps.map((s) => s.label)).toEqual(['Visit', 'Sign-Up', 'Guide Open or Download', 'Purchase']);
    expect(vm.steps.map((s) => s.note)).toEqual([null, '30% of visits', '33% of sign-ups', '33% of people who signed up']);
    expect(vm.steps[0]?.pct).toBe(100);
  });

  it('lists all five skills, and reads a rate it cannot divide as a dash', () => {
    expect(vm.skills).toHaveLength(5);
    const brain = vm.skills.find((s) => s.key === 'ai-brain-setup');
    expect(brain).toMatchObject({ title: 'AI Brain Setup', visits: '6', signups: '2', rate: '33%', opened: '1', purchases: '1', paidRate: '50%' });
    const tuneup = vm.skills.find((s) => s.key === 'ai-brain-tuneup');
    expect(tuneup).toMatchObject({ visits: '0', signups: '0', rate: '–', paidRate: '–' });
  });

  it('names untagged traffic, and shows a missing tag as a dash', () => {
    const untagged = vm.sources.find((s) => s.source === LEAD_MAGNETS_COPY.untagged);
    expect(untagged).toMatchObject({ medium: '–', campaign: '–', content: '–', visits: '4', signups: '1' });
    const ig = vm.sources.find((s) => s.source === 'instagram');
    expect(ig).toMatchObject({ medium: 'dm', campaign: 'free-brain', content: '–', visits: '6', signups: '2', purchases: '1' });
  });

  it('labels every health check in words, and says when tracking began', () => {
    expect(vm.checks.map((c) => c.label)).toEqual(['Visit Tracking', 'UTM Tags on Visits', 'Sign-Ups Matched to a Visit', 'Sign-Ups With a First Touch', 'Test Accounts Left Out']);
    for (const c of vm.checks) expect(c.toneLabel).toBe(c.key === 'tests' ? 'Excluded' : LEAD_MAGNETS_COPY.tones[c.tone]);
    expect(vm.checks.find((c) => c.key === 'tests')?.detail).toBe('2 sign-ups and 5 visits in this range.');
    expect(vm.checks.find((c) => c.key === 'tagged')?.detail).toBe('60% of visits carry a UTM tag (6 of 10).');
    expect(vm.since).toBe('Visits counted from Nov 26, 2026');
  });

  it('describes each chart for a screen reader, and labels the range in Central Time', () => {
    expect(vm.visits.aria).toMatch(/^Visits per day, Nov 7 to Dec 6: 10 visits in all, most on Dec 1 \(6\)\.$/);
    expect(vm.signups.aria).toMatch(/^Sign-Ups per day, .*: 3 sign-ups in all/);
    expect(vm.visits.bars).toHaveLength(30);
    expect(vm.range).toBe('Nov 7 to Dec 6, Central Time');
  });

  it('shows Sample Data only for the fixture’s figures', () => {
    expect(vm.sample).toBe(false);
    expect(leadMagnetsVM(sampleLeadMagnetsReport(range, NOW), NOW).sample).toBe(true);
  });

  it('warns, in words, when nothing has been recorded', () => {
    const empty = leadMagnetsVM(
      leadMagnetsReport(range, { byDayPage: [], visitorsByPage: [], visitors: 0, tagged: 0, bySource: [] }, [], { trackingSince: null, lastVisitAt: null, lastSignupAt: null, testSignups: 0, testVisits: 0 }, NOW),
      NOW,
    );
    expect(empty.checks.find((c) => c.key === 'visits')).toMatchObject({ tone: 'warn', toneLabel: 'Check', detail: 'No visits recorded yet.' });
    expect(empty.stats.map((s) => s.value)).toEqual(['0', '0', '–', '0', '0', '–']);
    expect(empty.sources).toEqual([]);
    expect(empty.since).toBe('No visits recorded yet');
  });
});

describe('the range select', () => {
  it('offers the last 30, 7 and 90 days, 30 first', () => {
    expect(RANGE_OPTIONS).toEqual([
      { value: '30', label: 'Last 30 days' },
      { value: '7', label: 'Last 7 days' },
      { value: '90', label: 'Last 90 days' },
    ]);
    expect(rangeLabelOf(90)).toBe('Last 90 days');
  });
});
