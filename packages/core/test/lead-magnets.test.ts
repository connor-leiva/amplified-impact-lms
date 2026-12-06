// D-291: Revenue › Lead Magnets. The tag rules both the free-skill pages and the API use, the range (the last 30 days in
// the program zone by default), and the report's counting: each opt-in once, each paying person once, every skill and
// every day listed, and Sounds Like You's sign-ups counted as opened.
import { describe, expect, it } from 'vitest';
import {
  LEAD_MAGNETS,
  LEAD_MAGNET_PAGES,
  NO_TAGS,
  OPENS_ON_PAGE,
  SEED_VISITOR_PREFIX,
  cleanTag,
  hasTags,
  isSeedVisitorId,
  isVisitorId,
  leadMagnetOfPath,
  referrerHost,
  tagsFromBody,
  tagsFromQuery,
} from '../src/lead-attribution';
import {
  DEFAULT_LEAD_MAGNET_DAYS,
  LEAD_MAGNET_RANGES,
  SOURCES_MAX,
  leadHealthChecks,
  leadMagnetRange,
  DIRECT_SOURCE,
  leadMagnetsReport,
  matchesSource,
  parseLeadMagnetsQuery,
  pct,
  sampleLeadMagnetsReport,
} from '../src/lead-magnets';
import type { LeadHealthRows, LeadLinkRow, LeadSignupRow, LeadVisitCounts } from '../src/lead-magnets';
import { FREE_SKILLS } from '../src/skills';
import { programDay, programDayStart } from '../src/console-usage';

// 2026-12-06 10:00 CT (16:00 UTC).
const NOW = Date.UTC(2026, 11, 6, 16, 0, 0);

describe('the five free skills', () => {
  it('lists the Library’s free five, in its order, with their titles', () => {
    expect(LEAD_MAGNET_PAGES).toEqual(['ai-brain-setup', 'voice-profile', 'ai-brain-tuneup', 'perfect-week', 'inbox-meeting-follow-through']);
    expect(LEAD_MAGNETS.map((m) => m.title)).toEqual(['AI Brain Setup', 'Sounds Like You: Your AI Voice Profile', 'AI Brain Tune-Up', 'Perfect Week', 'Inbox and Meeting Follow-Through']);
  });

  it('opens the four account skills in the account, and only Sounds Like You on its own page', () => {
    expect(OPENS_ON_PAGE).toEqual(['voice-profile']);
    for (const page of LEAD_MAGNET_PAGES.filter((p) => !OPENS_ON_PAGE.includes(p))) expect(FREE_SKILLS).toContain(page);
  });

  it('knows a page by its path, with or without a trailing slash, and nothing else', () => {
    expect(leadMagnetOfPath('/ai-brain-setup')).toBe('ai-brain-setup');
    expect(leadMagnetOfPath('/Voice-Profile/')).toBe('voice-profile');
    expect(leadMagnetOfPath('/ai101')).toBeNull();
    expect(leadMagnetOfPath('/learn/skills/ai-brain-setup')).toBeNull();
    expect(leadMagnetOfPath('/')).toBeNull();
  });
});

describe('tags', () => {
  it('cleans a hand-typed tag: trimmed, lower case, spaces to hyphens, safe characters only', () => {
    expect(cleanTag(' Instagram ')).toBe('instagram');
    expect(cleanTag('Free AI Brain  Setup')).toBe('free-ai-brain-setup');
    expect(cleanTag('dm<script>')).toBe('dmscript');
    expect(cleanTag('a'.repeat(140))).toHaveLength(100);
    expect(cleanTag('')).toBeNull();
    expect(cleanTag('   ')).toBeNull();
    expect(cleanTag('!!!')).toBeNull();
    expect(cleanTag(42)).toBeNull();
    expect(cleanTag(null)).toBeNull();
  });

  it('reads the four tags from a query string and ignores the rest', () => {
    expect(tagsFromQuery('?src=ig&utm_source=instagram&utm_medium=dm&utm_campaign=free-ai-brain-setup&utm_content=brain&fbclid=x')).toEqual({
      utmSource: 'instagram',
      utmMedium: 'dm',
      utmCampaign: 'free-ai-brain-setup',
      utmContent: 'brain',
    });
    expect(tagsFromQuery('utm_source=Instagram')).toEqual({ ...NO_TAGS, utmSource: 'instagram' });
    expect(tagsFromQuery('')).toEqual(NO_TAGS);
    expect(tagsFromQuery(null)).toEqual(NO_TAGS);
    expect(hasTags(NO_TAGS)).toBe(false);
    expect(hasTags({ ...NO_TAGS, utmContent: 'brain' })).toBe(true);
  });

  it('reads the four tags from a JSON body, refusing anything but text', () => {
    expect(tagsFromBody({ utmSource: 'Instagram', utmMedium: 7, utmCampaign: ['x'], utmContent: 'brain' })).toEqual({ ...NO_TAGS, utmSource: 'instagram', utmContent: 'brain' });
    expect(tagsFromBody(undefined)).toEqual(NO_TAGS);
  });

  it('keeps only a referrer’s host', () => {
    expect(referrerHost('https://l.instagram.com/?u=https%3A%2F%2Fwww.amplifiedimpact.io%2F&e=abc')).toBe('l.instagram.com');
    expect(referrerHost('javascript:alert(1)')).toBeNull();
    expect(referrerHost('not a url')).toBeNull();
    expect(referrerHost('')).toBeNull();
  });

  it('takes a browser id only as 32 lower-case hex characters', () => {
    expect(isVisitorId('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isVisitorId('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
    expect(isVisitorId('0123')).toBe(false);
    expect(isVisitorId('someone@example.com')).toBe(false);
  });

  it('never takes a seed row’s browser id as a browser’s, so only a seed can write one', () => {
    const seeded = `${SEED_VISITOR_PREFIX}${'0'.repeat(27)}`;
    expect(isSeedVisitorId(seeded)).toBe(true);
    expect(isVisitorId(seeded)).toBe(false);
    expect(isSeedVisitorId('0123456789abcdef0123456789abcdef')).toBe(false);
    expect(isSeedVisitorId(null)).toBe(false);
  });
});

describe('the range', () => {
  it('defaults to the last 30 days in the program zone (CT), today included', () => {
    expect(DEFAULT_LEAD_MAGNET_DAYS).toBe(30);
    expect(LEAD_MAGNET_RANGES[0].days).toBe(30);
    const parsed = parseLeadMagnetsQuery({}, NOW);
    expect(parsed).toEqual({ ok: true, value: leadMagnetRange(30, NOW), source: null });
    if (!parsed.ok) return;
    expect(parsed.value).toMatchObject({ days: 30, from: '2026-11-07', to: '2026-12-06' });
    // Midnight in Chicago (CST, UTC-6), and the next midnight after the last day.
    expect(parsed.value.fromMs).toBe(Date.UTC(2026, 10, 7, 6));
    expect(parsed.value.toMs).toBe(Date.UTC(2026, 11, 7, 6));
  });

  it('follows the program zone’s day, not UTC’s', () => {
    // 11:30 PM CT on Dec 6 is already Dec 7 in UTC.
    const late = Date.UTC(2026, 11, 7, 5, 30);
    expect(programDay(late)).toBe('2026-12-06');
    expect(leadMagnetRange(7, late)).toMatchObject({ from: '2026-11-30', to: '2026-12-06' });
  });

  it('takes 7, 30 or 90 days and refuses anything else', () => {
    for (const days of [7, 30, 90]) expect(parseLeadMagnetsQuery({ days: String(days) }, NOW)).toMatchObject({ ok: true, value: { days } });
    expect(parseLeadMagnetsQuery({ days: '' }, NOW)).toMatchObject({ ok: true, value: { days: 30 } });
    for (const days of ['14', '0', '-7', '30.5', 'all', '9999']) expect(parseLeadMagnetsQuery({ days }, NOW)).toEqual({ ok: false, field: 'days' });
  });
});

const range = leadMagnetRange(7, NOW);
const signup = (over: Partial<LeadSignupRow>): LeadSignupRow => ({
  person: 'a',
  page: 'ai-brain-setup',
  day: '2026-12-05',
  ...NO_TAGS,
  linked: false,
  opened: false,
  purchased: false,
  ...over,
});
const noVisits: LeadVisitCounts = { byDayPage: [], visitorsByPage: [], visitors: 0, bySource: [], tagged: 0 };
const health: LeadHealthRows = { trackingSince: null, lastVisitAt: null, lastSignupAt: null, testSignups: 0, testVisits: 0 };
const DM = { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-ai-brain-setup', utmContent: 'brain' };

describe('the report', () => {
  it('lists all five skills and every day of the range, with zeros when nothing happened', () => {
    const r = leadMagnetsReport(range, noVisits, [], health, NOW);
    expect(r.skills.map((s) => s.page)).toEqual(LEAD_MAGNET_PAGES);
    expect(r.skills.every((s) => s.visits === 0 && s.signups === 0)).toBe(true);
    expect(r.daily.map((d) => d.day)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(r.totals).toEqual({ visits: 0, visitors: 0, signups: 0, opened: 0, purchases: 0, revenueCents: 0, people: 0 });
    expect(r.sources).toEqual([]);
    expect(r.sample).toBe(false);
    expect(r.source).toBeNull();
    expect(r.sourceOptions).toEqual([]);
    expect(r.tracking).toEqual({ links: 0, fullyTagged: 0, issues: [] });
  });

  it('counts each opt-in once and each paying person once', () => {
    const rows = [
      signup({ person: 'a', page: 'ai-brain-setup', purchased: true, opened: true }),
      signup({ person: 'a', page: 'perfect-week', purchased: true }),
      signup({ person: 'b', page: 'perfect-week' }),
    ];
    const r = leadMagnetsReport(range, noVisits, rows, health, NOW);
    expect(r.totals).toMatchObject({ signups: 3, people: 2, purchases: 1, opened: 1 });
    // Per skill, a person who opted in to two skills counts under each.
    expect(r.skills.find((s) => s.page === 'perfect-week')).toMatchObject({ signups: 2, purchases: 1, opened: 0 });
    expect(r.skills.find((s) => s.page === 'ai-brain-setup')).toMatchObject({ signups: 1, purchases: 1, opened: 1 });
  });

  it('counts every Sounds Like You opt-in as opened, since it opens on its own page', () => {
    const r = leadMagnetsReport(range, noVisits, [signup({ page: 'voice-profile' }), signup({ person: 'b', page: 'voice-profile' })], health, NOW);
    expect(r.skills.find((s) => s.page === 'voice-profile')).toMatchObject({ signups: 2, opened: 2 });
  });

  it('leaves out an opt-in outside the range or for another page', () => {
    const rows = [signup({ day: '2026-11-29' }), signup({ page: 'ai101' }), signup({ day: '2026-12-06' })];
    const r = leadMagnetsReport(range, noVisits, rows, health, NOW);
    expect(r.totals.signups).toBe(1);
    expect(r.daily.find((d) => d.day === '2026-12-06')?.signups).toBe(1);
  });

  it('puts visits on their day and page, and splits sources by visit tags and opt-in first touch', () => {
    const visits: LeadVisitCounts = {
      byDayPage: [
        { day: '2026-12-05', page: 'ai-brain-setup', visits: 10 },
        { day: '2026-12-06', page: 'voice-profile', visits: 4 },
        { day: '2026-12-06', page: 'ai101', visits: 99 },
      ],
      visitorsByPage: [{ page: 'ai-brain-setup', visitors: 8 }],
      visitors: 11,
      bySource: [
        { ...DM, visits: 9, visitors: 7 },
        { ...NO_TAGS, visits: 5, visitors: 4 },
      ],
      tagged: 9,
    };
    const rows = [signup({ ...DM, linked: true, purchased: true }), signup({ person: 'b', ...DM, linked: true }), signup({ person: 'c' })];
    const r = leadMagnetsReport(range, visits, rows, { ...health, testSignups: 2, testVisits: 3 }, NOW);
    expect(r.totals).toMatchObject({ visits: 14, visitors: 11, signups: 3 });
    expect(r.daily.find((d) => d.day === '2026-12-05')?.visits).toBe(10);
    expect(r.skills[0]).toMatchObject({ page: 'ai-brain-setup', visits: 10, visitors: 8, signups: 3 });
    expect(r.sources).toEqual([
      { ...DM, visits: 9, visitors: 7, signups: 2, opened: 0, purchases: 1, revenueCents: 0 },
      { ...NO_TAGS, visits: 5, visitors: 4, signups: 1, opened: 0, purchases: 0, revenueCents: 0 },
    ]);
    expect(r.health).toMatchObject({ visitsTagged: 9, signupsLinked: 2, signupsTagged: 2, testSignups: 2, testVisits: 3 });
    // With no filter, the choices are the range's own sources, busiest first, and "(direct)" for none.
    expect(r.sourceOptions).toEqual(['instagram', DIRECT_SOURCE]);
  });

  it('counts what each paying person spent once in the totals, from their earliest opt-in, and under each skill they chose', () => {
    const rows = [
      // a: two opt-ins; the earlier one's figure counts every payment after it, so it is the larger.
      signup({ person: 'a', page: 'ai-brain-setup', day: '2026-12-01', purchased: true, revenueCents: 103_400 }),
      signup({ person: 'a', page: 'perfect-week', day: '2026-12-03', purchased: true, revenueCents: 3_700 }),
      signup({ person: 'b', page: 'perfect-week', purchased: true, revenueCents: 3_700 }),
      signup({ person: 'c', page: 'perfect-week', revenueCents: 0 }),
    ];
    const r = leadMagnetsReport(range, noVisits, rows, health, NOW);
    expect(r.totals).toMatchObject({ purchases: 2, revenueCents: 107_100 });
    expect(r.skills.find((s) => s.page === 'perfect-week')).toMatchObject({ purchases: 2, revenueCents: 7_400 });
    expect(r.skills.find((s) => s.page === 'ai-brain-setup')).toMatchObject({ purchases: 1, revenueCents: 103_400 });
  });

  it('says which source the figures follow, and keeps the choices the API counted over every source', () => {
    const r = leadMagnetsReport(range, noVisits, [signup({ ...DM })], health, NOW, false, { source: 'instagram', sourceOptions: ['instagram', 'newsletter', DIRECT_SOURCE] });
    expect(r.source).toBe('instagram');
    expect(r.sourceOptions).toEqual(['instagram', 'newsletter', DIRECT_SOURCE]);
  });

  it('lists at most fifty sources', () => {
    const rows = Array.from({ length: 70 }, (_, i) => signup({ person: `p${i}`, utmSource: `s${i}` }));
    expect(leadMagnetsReport(range, noVisits, rows, health, NOW).sources).toHaveLength(SOURCES_MAX);
  });
});

describe('Tracking Health', () => {
  it('warns when no visit came in the last two days, and when tags or matches fall under 80%', () => {
    const r = leadMagnetsReport(range, { ...noVisits, byDayPage: [{ day: '2026-12-06', page: 'perfect-week', visits: 10 }], tagged: 7 }, [signup({ linked: true, ...DM })], { ...health, lastVisitAt: NOW - 3 * 86_400_000 }, NOW);
    const checks = Object.fromEntries(leadHealthChecks(r, NOW).map((c) => [c.key, c]));
    expect(checks.visits?.tone).toBe('warn');
    expect(checks.tagged).toMatchObject({ tone: 'warn', count: 7, of: 10, share: 0.7 });
    expect(checks.linked).toMatchObject({ tone: 'ok', share: 1 });
    expect(checks.firstTouch).toMatchObject({ tone: 'ok', share: 1 });
    expect(checks.tests?.tone).toBe('info');
  });

  it('is calm about shares with nothing to divide, and ok with a recent visit', () => {
    const r = leadMagnetsReport(range, noVisits, [], { ...health, lastVisitAt: NOW - 60_000 }, NOW);
    const checks = leadHealthChecks(r, NOW);
    expect(checks.map((c) => c.tone)).toEqual(['ok', 'info', 'info', 'info', 'info']);
  });

  it('names each link missing a source, medium or campaign, busiest first, and counts the fully tagged ones', () => {
    const link = (over: Partial<LeadLinkRow>): LeadLinkRow => ({ page: 'ai-brain-setup', utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-brain', referrer: null, src: null, visits: 10, ...over });
    const r = leadMagnetsReport(
      range,
      {
        ...noVisits,
        byLink: [
          link({}),
          link({ page: 'perfect-week', utmCampaign: null, visits: 4 }),
          link({ page: 'voice-profile', utmSource: null, utmMedium: null, utmCampaign: null, referrer: 'l.instagram.com', visits: 12 }),
          link({ page: 'ai-brain-tuneup', utmMedium: null, utmCampaign: null, visits: 2 }),
          link({ page: 'ai101', utmSource: null, utmMedium: null, utmCampaign: null, visits: 50 }),
          link({ page: 'perfect-week', visits: 0 }),
        ],
      },
      [],
      health,
      NOW,
    );
    expect(r.tracking).toMatchObject({ links: 4, fullyTagged: 1 });
    expect(r.tracking.issues.map((i) => [i.title, i.missing, i.visits, i.referrer])).toEqual([
      ['Sounds Like You: Your AI Voice Profile', ['utm_source', 'utm_medium', 'utm_campaign'], 12, 'l.instagram.com'],
      ['Perfect Week', ['utm_campaign'], 4, null],
      ['AI Brain Tune-Up', ['utm_medium', 'utm_campaign'], 2, null],
    ]);
  });
});

describe('the source filter', () => {
  it('takes no source, "(direct)", or one source exactly as stored, and refuses anything else', () => {
    expect(parseLeadMagnetsQuery({}, NOW)).toMatchObject({ ok: true, source: null });
    expect(parseLeadMagnetsQuery({ source: '' }, NOW)).toMatchObject({ ok: true, source: null });
    expect(parseLeadMagnetsQuery({ days: '7', source: 'instagram' }, NOW)).toMatchObject({ ok: true, value: { days: 7 }, source: 'instagram' });
    expect(parseLeadMagnetsQuery({ source: DIRECT_SOURCE }, NOW)).toMatchObject({ ok: true, source: DIRECT_SOURCE });
    for (const source of ['Instagram', 'insta gram', "x'; drop table users", ['instagram'], 'a'.repeat(101)]) {
      expect(parseLeadMagnetsQuery({ source }, NOW)).toEqual({ ok: false, field: 'source' });
    }
    expect(parseLeadMagnetsQuery({ days: '14', source: 'instagram' }, NOW)).toEqual({ ok: false, field: 'days' });
  });

  it('matches a row by its utm_source, "(direct)" by having none', () => {
    expect(matchesSource({ utmSource: 'instagram' }, null)).toBe(true);
    expect(matchesSource({ utmSource: 'instagram' }, 'instagram')).toBe(true);
    expect(matchesSource({ utmSource: 'instagram' }, 'facebook')).toBe(false);
    expect(matchesSource({ utmSource: null }, DIRECT_SOURCE)).toBe(true);
    expect(matchesSource({ utmSource: 'instagram' }, DIRECT_SOURCE)).toBe(false);
  });
});

describe('pct', () => {
  it('rounds to one decimal, shows a rate over 100% as it is, and an en dash for nothing to divide', () => {
    expect(pct(1, 3)).toBe('33.3%');
    expect(pct(3, 10)).toBe('30.0%');
    expect(pct(5, 4)).toBe('125.0%');
    expect(pct(0, 0)).toBe('–');
  });
});

describe('the sample (fixture mode only)', () => {
  it('is marked sample, is the same every time, and has the report’s shape', () => {
    const a = sampleLeadMagnetsReport(leadMagnetRange(30, NOW), NOW);
    const b = sampleLeadMagnetsReport(leadMagnetRange(30, NOW), NOW);
    expect(a).toEqual(b);
    expect(a.sample).toBe(true);
    expect(a.daily).toHaveLength(30);
    expect(a.skills).toHaveLength(5);
    expect(a.totals.visits).toBeGreaterThan(a.totals.signups);
    expect(a.totals.signups).toBeGreaterThan(a.totals.purchases);
    expect(a.health.trackingSince).toBeLessThan(programDayStart(a.from));
    expect(a.totals.revenueCents).toBeGreaterThan(0);
    expect(a.tracking.issues.length).toBeGreaterThan(0);
    expect(a.sourceOptions).toEqual(expect.arrayContaining(['instagram', 'newsletter', 'facebook', DIRECT_SOURCE]));
  });

  it('follows the source filter, and keeps every source as a choice', () => {
    const all = sampleLeadMagnetsReport(leadMagnetRange(30, NOW), NOW);
    const ig = sampleLeadMagnetsReport(leadMagnetRange(30, NOW), NOW, 'instagram');
    const direct = sampleLeadMagnetsReport(leadMagnetRange(30, NOW), NOW, DIRECT_SOURCE);
    expect(ig.source).toBe('instagram');
    expect(ig.sourceOptions).toEqual(all.sourceOptions);
    expect(ig.sources.every((s) => s.utmSource === 'instagram')).toBe(true);
    expect(direct.sources.every((s) => s.utmSource === null)).toBe(true);
    expect(ig.totals.visits + direct.totals.visits).toBeLessThan(all.totals.visits);
    expect(ig.totals.visits).toBeGreaterThan(0);
  });
});
