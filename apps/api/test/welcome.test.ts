// The cohort welcome job: one send, the switch, no backfill, the test allowlist, and the GHL tag. And THE
// RULE: no one whose enrollment existed when the switch came on is ever mailed, whatever the cohort's send time
// or live state; the flip records that switch-on time. D-275: the job never waits on Week 0's baseline table (the
// rebuilt Step 3 has none at its top level), and an owner Week 0's Due is behind gets the late-buyer copy.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { WELCOME_SENT_TAG, WELCOME_TEST_ADDRESS } from '@ai/core';
import { build } from '../src/app';
import type { App } from '../src/app';
import { settleEmails } from '../src/auth';
import { accounts, auditLog, cohortEnrollments, cohorts, consoleFlags, emailLog, modules, plans, sessions, teams, users } from '../src/db/schema';
import { SKILL_EMAIL_LOGO_URL } from '../src/email/templates/branded-html';
import { invalidateConsoleFlags } from '../src/console/flags';
import { renderTemplate } from '../src/email/templates';
import { outboxFor, resetOutbox, resetRenderer, setRenderer } from '../src/email/transport';
import type { Fetch } from '../src/integrations/ghl';
import { runGhlWelcomeSync } from '../src/jobs/ghl-welcome';
import { sendDueWelcomes } from '../src/jobs/welcome';
import { settleObserved } from '../src/lib/observe';
import { resetDatabase, testDatabase } from './helpers';
import { liveWithCourse, setWeek0Due } from './accelerator-course';

const ENABLED = Date.parse('2026-12-09T15:00:00Z');
const ENROLLED_EARLY = Date.parse('2026-11-01T15:00:00Z');
const ENROLLED_LATE = Date.parse('2026-12-10T15:00:00Z');
const NOW = Date.parse('2026-12-10T18:00:00Z');

const log = { info() {}, warn() {}, error() {} };
const database = () => testDatabase();

async function seedOwner(id: string, email: string, enrolled: number, test = false, planStatus: 'active' | 'ended' = 'active'): Promise<void> {
  const d = await database();
  await d.insert(users).values({
    id,
    email,
    name: 'Pat Buyer',
    kind: 'learner',
    role: 'Team Owner',
    tier: 'team',
    teamId: `t_${id}`,
    cohortId: 'dec26',
    status: 'invited',
    joined: enrolled,
    isTest: test,
  });
  await d.insert(teams).values({ id: `t_${id}`, name: 'Pat Group', ownerId: id, seats: 2 });
  await d.insert(accounts).values({ id: `a_${id}`, teamId: `t_${id}`, ownerUserId: id, ownerEmail: email, name: 'Pat Group', createdAt: enrolled });
  await d.insert(plans).values({
    id: `plan_${id}`,
    accountId: `a_${id}`,
    kind: 'cohort',
    option: 'full',
    seats: 2,
    cohortId: 'dec26',
    status: planStatus,
    startsAt: enrolled,
    orderId: `order_${id}`,
    createdAt: enrolled,
  });
}

/** A second cohort plan for an owner `seedOwner` made: someone who buys again. */
async function seedPlan(id: string, owner: string, created: number): Promise<void> {
  await (await database()).insert(plans).values({
    id,
    accountId: `a_${owner}`,
    kind: 'cohort',
    option: 'full',
    seats: 2,
    cohortId: 'dec26',
    status: 'active',
    startsAt: created,
    orderId: `order_${id}`,
    createdAt: created,
  });
}

/** The switch as a flip leaves it: on, with the switch-on time recorded. */
async function flag(on: boolean, at: number): Promise<void> {
  await (await database()).insert(consoleFlags).values({ key: 'cohort_welcome_email', on, sensitive: false, updatedAt: at, updatedBy: 'st1', turnedOnAt: on ? at : null });
}

const enrollment = async (userId: string) =>
  (await (await database()).select().from(cohortEnrollments).where(eq(cohortEnrollments.userId, userId)))[0];

/** The page's text, tags dropped. */
const visible = (h: string) =>
  h
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(?:span|a)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#847;|&zwnj;|&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

beforeAll(() => {
  process.env.APP_URL = 'https://learn.amplifiedimpact.test';
  setRenderer(renderTemplate);
});

beforeEach(async () => {
  process.env.FIXED_NOW = new Date(NOW).toISOString();
  // The course as a deploy stores it: the welcome reads Week 0's Due, title, steps and baseline from it.
  await resetDatabase(liveWithCourse());
  resetOutbox();
});

afterAll(() => {
  delete process.env.FIXED_NOW;
  delete process.env.APP_URL;
  resetRenderer();
});

describe('sendDueWelcomes', () => {
  it('sends nothing while the switch is off, and writes no row', async () => {
    await seedOwner('u_off', 'off@example.com', ENROLLED_LATE);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out.held).toBe(true);
    expect(outboxFor({ template: 'cohort-welcome' })).toHaveLength(0);
    expect(await (await database()).select().from(cohortEnrollments)).toHaveLength(0);
  });

  it('sends once when the enrollment is due, and not again', async () => {
    await flag(true, ENABLED);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    const first = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(first.sent).toBe(1);
    const mail = outboxFor({ to: 'new@example.com', template: 'cohort-welcome' });
    expect(mail).toHaveLength(1);
    expect(mail[0]?.subject).toBe('🎉 Welcome to the December 2026 Cohort: You’re In');
    expect(mail[0]?.html).toContain('Pat, You’re In!');
    expect(mail[0]?.html).toContain('You’re getting this because you enrolled in the December 2026 Cohort.');
    expect(mail[0]?.html).toContain(' MT');
    expect(mail[0]?.html).not.toMatch(/[–—]/);
    const second = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(second.sent).toBe(0);
    expect(outboxFor({ to: 'new@example.com', template: 'cohort-welcome' })).toHaveLength(1);
    const [row] = await (await database()).select().from(cohortEnrollments).where(eq(cohortEnrollments.userId, 'u_new'));
    expect(row?.welcomeStatus).toBe('sent');
    expect(row?.welcomeSentAt).toBe(NOW);
  });

  it('does not backfill someone already enrolled in a live cohort when the switch comes on', async () => {
    await flag(true, ENABLED);
    await seedOwner('u_old', 'old@example.com', ENROLLED_EARLY);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out.skipped).toBe(1);
    expect(out.sent).toBe(0);
    expect(outboxFor({ template: 'cohort-welcome' })).toHaveLength(0);
    const [row] = await (await database()).select().from(cohortEnrollments).where(eq(cohortEnrollments.userId, 'u_old'));
    expect(row?.welcomeStatus).toBe('skipped');
    const [logged] = await (await database()).select().from(emailLog).where(eq(emailLog.to, 'old@example.com'));
    expect(logged).toMatchObject({ status: 'skipped', template: 'cohort-welcome' });
  });

  it('leaves a test user unsent', async () => {
    await flag(true, ENABLED);
    await seedOwner('u_tester', 'tester@example.com', ENROLLED_LATE, true);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out.sent).toBe(0);
    expect(outboxFor({ template: 'cohort-welcome' })).toHaveLength(0);
    const [row] = await (await database()).select().from(cohortEnrollments).where(eq(cohortEnrollments.userId, 'u_tester'));
    expect(row?.welcomeStatus ?? null).toBeNull();
  });

  it('queues welcome-sent for a real send and skips a test user', async () => {
    await flag(true, ENABLED);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    await seedOwner('u_tester', 'tester@example.com', ENROLLED_LATE, true);
    await sendDueWelcomes({ db: await database(), log, now: NOW });
    await (await database())
      .update(cohortEnrollments)
      .set({ welcomeStatus: 'sent', welcomeSentAt: NOW })
      .where(eq(cohortEnrollments.userId, 'u_tester'));
    const calls: { url: string; body: { tags?: string[]; email?: string } | null }[] = [];
    const fetch: Fetch = async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as { tags?: string[]; email?: string }) : null;
      calls.push({ url, body });
      if (url.endsWith('/contacts/upsert')) return Response.json({ contact: { id: 'c_new', tags: [] }, new: true });
      return Response.json({ tags: body?.tags ?? [] });
    };
    const d = await database();
    const sync = await runGhlWelcomeSync({ db: d, log, config: { token: 'pit-test', locationId: 'loc_test' }, fetch });
    expect(sync.synced).toBe(1);
    expect(calls.some((c) => c.body?.tags?.includes(WELCOME_SENT_TAG))).toBe(true);
    expect(calls.some((c) => c.body?.email === 'tester@example.com')).toBe(false);
    const [row] = await d.select().from(cohortEnrollments).where(and(eq(cohortEnrollments.userId, 'u_new'), eq(cohortEnrollments.cohortId, 'dec26')));
    expect(row?.ghlSyncedAt).not.toBeNull();
    expect(row?.ghlContactId).toBe('c_new');
  });
});

describe('the welcome in the Week 0 Is Open email’s design, with everything from data', () => {
  const welcomeOf = async () => {
    // The first live build as Connor's schedule has it (the demo seed's sessions survive the curriculum ensure).
    await (await database()).update(sessions).set({ start: Date.parse('2026-12-02T19:00:00Z'), mins: 90 }).where(eq(sessions.id, 'dec26-s1'));
    await flag(true, ENABLED);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    await sendDueWelcomes({ db: await database(), log, now: NOW });
    const [mail] = outboxFor({ to: 'new@example.com', template: 'cohort-welcome' });
    return { html: mail?.html ?? '', text: mail?.text ?? '' };
  };
  const flagTour = async () =>
    (await database()).execute(sql`
      update modules set course = jsonb_set(course, '{media}', ${JSON.stringify([
        {
          type: 'video',
          id: 'lms-tour',
          title: 'How the LMS Works',
          source: { upload: 'uploads/2026/12/tour.mp4', name: 'tour.mp4', size: 1000, type: 'video/mp4' },
          transcript: { upload: 'uploads/2026/12/tour.vtt', name: 'tour.vtt', size: 10, type: 'text/vtt' },
          tour: true,
        },
      ])}::jsonb) where id = 'accelerator-week-0'`);

  it('is the Week 0 Is Open email’s document: the band, the confetti, the card, the button, the list, the box, the sign-off', async () => {
    const { html } = await welcomeOf();
    expect(html).toContain(`src="${SKILL_EMAIL_LOGO_URL}"`);
    expect(html).toContain('src="https://learn.amplifiedimpact.io/brand/week0-confetti.gif"');
    expect(html).toContain('class="ai-gif"');
    const text = visible(html);
    expect(text).toContain('Amplified AI Accelerator · December 2026 Cohort Pat, You’re In! Welcome to the December 2026 Cohort.');
    expect(text).toContain('Start here Week 0 Is Open');
    expect(html).toContain('href="https://learn.amplifiedimpact.test/learn/week/0"');
    expect(html).toContain('>Start Week 0</a>');
    expect(text).toContain('Sign in, then click Week 0. If you still see the Skill Library, reload the page.');
    expect(text).toContain('Mark your calendar Our First Live Build');
    expect(text).toContain('Here’s to the journey ahead. We can’t wait to see what you build. Connor and the Amplified Impact team');
    expect(text).toContain('Questions? Write to support@amplifiedimpact.io. Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.');
    expect(html).not.toMatch(/[–—]|&mdash;|&ndash;/);
    expect(html).not.toMatch(/\bOperator\b/);
  });

  it('gives an owner who enrolled after Week 0’s Due (Mon, Nov 30) the late-buyer copy, and the first live build from its session (D-275)', async () => {
    const { html, text } = await welcomeOf();
    const v = visible(html);
    expect(v).toContain('Start here Week 0 Is Open Week 0 gets you, your team and your AI ready, so you hit the ground running in Week 1. It’s already open, so start now and catch up before our first live build.');
    expect(v).toContain('Our First Live Build Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT Get as far as you can on Week 0 before then, so you and your AI Implementer can build your first hire live with the cohort.');
    expect(html).toContain('You’re in! Week 0 is already open. Start now so you’re ready for our first live build.&#847;');
    expect(text).toContain('Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT');
    for (const out of [v, text]) {
      expect(out).not.toMatch(/\bdue\b/i);
      expect(out).not.toContain('Nov 30');
    }
  });

  it('names the due date, from Week 0’s Due, while it is still ahead at send', async () => {
    await setWeek0Due(await database(), 'dec26', Date.parse('2026-12-12T19:00:00Z'));
    const { html, text } = await welcomeOf();
    const v = visible(html);
    expect(v).toContain('It’s due Sat, Dec 12, 2026 at 12:00 PM MT / 1:00 PM CT.');
    expect(v).toContain('Our First Live Build Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT Finish Week 0 by Sat, Dec 12,');
    expect(html).toContain('You’re in! Week 0 is open, and it’s due Sat, Dec 12 at 12:00 PM MT / 1:00 PM CT.&#847;');
    expect(text).not.toContain('already open, so start now');
  });

  it('names no task count: the baseline item is Connor’s (D-275)', async () => {
    const { html, text } = await welcomeOf();
    expect(visible(html)).toContain('Start Your Time Baseline Time the work you already do. We’ll measure against it for the rest of the cohort.');
    expect(text).toContain('Start Your Time Baseline: Time the work you already do. We’ll measure against it for the rest of the cohort.');
    expect(`${visible(html)}${text}`).not.toMatch(/\b(?:six|seven|\d+) tasks\b/i);
  });

  it('names Week 0 by the title the course page shows, with its step count, read from the stored module', async () => {
    expect(visible((await welcomeOf()).html)).toContain('Start Week 0 · Foundations Foundations is the Week 0 course, and it has eight steps.');
    resetOutbox();
    const d = await database();
    await d.delete(cohortEnrollments);
    await d.delete(consoleFlags);
    await d.execute(sql`update modules set course = jsonb_set(course, '{title}', '"Get Ready"') where id = 'accelerator-week-0'`);
    await d.delete(plans);
    await d.delete(accounts);
    await d.delete(teams).where(eq(teams.id, 't_u_new'));
    await d.delete(users).where(eq(users.id, 'u_new'));
    const renamed = visible((await welcomeOf()).html);
    expect(renamed).toContain('Start Week 0 · Get Ready Get Ready is the Week 0 course');
    expect(renamed).not.toContain('Foundations');
  });

  it('mentions the How the LMS Works tour only once it is flagged in Week 0’s Media (D-252)', async () => {
    const before = await welcomeOf();
    expect(before.html).not.toContain('How the LMS Works');
    expect(visible(before.html)).toContain('01 Start Week 0 · Foundations');
    resetOutbox();
    const d = await database();
    await d.delete(cohortEnrollments);
    await d.delete(consoleFlags);
    await d.delete(plans);
    await d.delete(accounts);
    await d.delete(teams).where(eq(teams.id, 't_u_new'));
    await d.delete(users).where(eq(users.id, 'u_new'));
    await flagTour();
    const after = await welcomeOf();
    expect(visible(after.html)).toContain('01 Watch How the LMS Works A quick tour of your new home for the Accelerator. It opens when you sign in');
    expect(visible(after.html)).toContain('02 Start Week 0 · Foundations');
    expect(after.text).toContain('01 Watch How the LMS Works: A quick tour of your new home for the Accelerator.');
  });

  it('gives an owner with no password and no Google account a set-password link', async () => {
    const { html } = await welcomeOf();
    expect(html).toMatch(/First time signing in\? <a href="https:\/\/learn\.amplifiedimpact\.test\/set-password\?token=[^"]+"[^>]*>Set Your Password<\/a> first\. This link works once and expires in 72 hours\./);
  });

  it('shows every clock MT first, with the same time in CT after it, in the late-buyer copy and the due-date copy', async () => {
    const check = (text: string, atLeast: number) => {
      const mt = [...text.matchAll(/\d{1,2}:\d{2}(?: (?:AM|PM))?(?: to \d{1,2}:\d{2} (?:AM|PM))? MT/g)];
      expect(mt.length).toBeGreaterThanOrEqual(atLeast);
      for (const m of mt) expect(text.slice((m.index ?? 0) + m[0].length), m[0]).toMatch(/^ \/ (?:[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, )?\d{1,2}:\d{2}/);
    };
    // Late: the first live build is the one clock.
    check(visible((await welcomeOf()).html), 1);
    // Due ahead: the preview, the card and the first live build.
    resetOutbox();
    const d = await database();
    await d.delete(cohortEnrollments);
    await d.delete(consoleFlags);
    await d.delete(plans);
    await d.delete(accounts);
    await d.delete(teams).where(eq(teams.id, 't_u_new'));
    await d.delete(users).where(eq(users.id, 'u_new'));
    await setWeek0Due(d, 'dec26', Date.parse('2026-12-12T19:00:00Z'));
    check(visible((await welcomeOf()).html), 3);
  });

  it('waits on the builder while Week 0 has no Due', async () => {
    await setWeek0Due(await database(), 'dec26', null);
    await flag(true, ENABLED);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out).toMatchObject({ sent: 0, waiting: 1 });
    expect(outboxFor({ template: 'cohort-welcome' })).toHaveLength(0);
    expect((await enrollment('u_new'))?.welcomeStatus ?? null).toBeNull();
  });
});

// D-275. Since Week 0 Step 3 was rebuilt as a checklist, its seven tasks are a check's subchecks and its task table sits
// in an accordion, so the step has no top-level table. The job used to read the baseline count off that table and log
// "cohort welcome is waiting on the builder" (no-baseline) every minute, never sending and never writing an Email log
// row. The email names no task count now, so nothing about the baseline step can hold the send.
describe('the welcome never waits on Week 0’s baseline table (D-275)', () => {
  /** Week 0 Step 3 as the live course has it: a check with seven subchecks, and the task table inside an accordion. */
  async function step3AsChecklist(): Promise<void> {
    const d = await database();
    const [m] = await d.select({ checklist: modules.checklist }).from(modules).where(eq(modules.id, 'accelerator-week-0'));
    const steps = m!.checklist as { ch?: string; paths?: Record<string, { blocks: { type: string }[] }> }[];
    const at = steps.findIndex((x) => /baseline/i.test(x.ch ?? ''));
    expect(at).toBeGreaterThanOrEqual(0);
    const tasks = Array.from({ length: 7 }, (_, n) => ({ id: `s3-t${n + 1}`, label: `Task ${n + 1}` }));
    const blocks = [
      { type: 'check', id: 's3-seven', title: 'Time all seven tasks at least once', role: 'owner', subchecks: tasks },
      { type: 'accordion', title: 'The Seven Tasks and the Hires That Take Them Over', body: [], table: { head: ['#', 'Task'], rows: tasks.map((t, n) => [String(n + 1), t.label]) } },
    ];
    steps[at] = { ...steps[at]!, paths: { claude: { blocks }, chatgpt: { blocks } } };
    await d.update(modules).set({ checklist: steps as never }).where(eq(modules.id, 'accelerator-week-0'));
    const [after] = await d.select({ checklist: modules.checklist }).from(modules).where(eq(modules.id, 'accelerator-week-0'));
    const step3 = (after!.checklist as typeof steps)[at]!;
    // No top-level table on either path: what the old count read as "no baseline".
    expect(Object.values(step3.paths ?? {}).flatMap((p) => p.blocks).some((x) => x.type === 'table')).toBe(false);
  }

  const watching = () => {
    const warned: string[] = [];
    return { warned, log: { info() {}, warn(_o: unknown, msg: string) { warned.push(msg); }, error() {} } };
  };

  it('sends to an owner when Step 3 has no top-level table, and logs no wait', async () => {
    await step3AsChecklist();
    await flag(true, ENABLED);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    const { warned, log: spy } = watching();
    const out = await sendDueWelcomes({ db: await database(), log: spy, now: NOW });
    expect(out).toMatchObject({ sent: 1, waiting: 0, failed: 0 });
    expect(warned).not.toContain('cohort welcome is waiting on the builder');
    const [mail] = outboxFor({ to: 'new@example.com', template: 'cohort-welcome' });
    expect(mail?.subject).toBe('🎉 Welcome to the December 2026 Cohort: You’re In');
    expect(mail?.text).toContain('Start Your Time Baseline: Time the work you already do.');
    expect(mail?.text).not.toMatch(/\bseven\b/i);
    expect(mail?.html).toContain('src="https://learn.amplifiedimpact.io/brand/week0-confetti.gif"');
    expect((await enrollment('u_new'))).toMatchObject({ welcomeStatus: 'sent', welcomeSentAt: NOW });
  });

  // The two owners who were waiting: one enrolled Nov 30 at about 11:00 AM MT, an hour before Week 0's Due; one bought
  // at about 7:00 PM MT, after it. Both are mailed on the next tick, both in the late-buyer copy (the Due has passed at
  // send). An owner the switch already skipped stays skipped: no backfill.
  it('mails both waiting owners on the next tick, in the late-buyer copy, and leaves a pre-switch skip skipped', async () => {
    const SWITCH_ON = Date.parse('2026-11-25T15:00:00Z');
    const BEFORE_DUE = Date.parse('2026-11-30T18:00:00Z'); // Mon, Nov 30, 11:00 AM MT
    const AFTER_DUE = Date.parse('2026-12-01T02:00:00Z'); // Mon, Nov 30, 7:00 PM MT
    const TICK = Date.parse('2026-12-01T16:00:00Z');
    process.env.FIXED_NOW = new Date(TICK).toISOString();
    await step3AsChecklist();
    await (await database()).update(sessions).set({ start: Date.parse('2026-12-02T19:00:00Z'), mins: 90 }).where(eq(sessions.id, 'dec26-s1'));
    await flag(true, SWITCH_ON);
    await seedOwner('u_pre', 'pre-switch@example.com', Date.parse('2026-11-24T15:00:00Z'));
    await seedOwner('u_morning', 'enrolled-before-due@example.com', BEFORE_DUE);
    await seedOwner('u_evening', 'bought-after-due@example.com', AFTER_DUE);

    const out = await sendDueWelcomes({ db: await database(), log, now: TICK });
    expect(out).toMatchObject({ sent: 2, skipped: 1, waiting: 0, failed: 0 });
    for (const to of ['enrolled-before-due@example.com', 'bought-after-due@example.com']) {
      const mail = outboxFor({ to, template: 'cohort-welcome' });
      expect(mail, to).toHaveLength(1);
      const v = visible(mail[0]!.html ?? '');
      expect(v, to).toContain('It’s already open, so start now and catch up before our first live build.');
      expect(v, to).toContain('Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT Get as far as you can on Week 0 before then');
      expect(v, to).not.toMatch(/\bdue\b/i);
      expect(mail[0]!.html, to).toContain('class="ai-gif"');
    }
    expect((await enrollment('u_pre'))).toMatchObject({ welcomeStatus: 'skipped', welcomeError: 'enrolled_before_switch' });
    expect(outboxFor({ to: 'pre-switch@example.com', template: 'cohort-welcome' })).toHaveLength(0);
    const sentLogs = await (await database()).select().from(emailLog).where(and(eq(emailLog.template, 'cohort-welcome'), eq(emailLog.status, 'skipped')));
    expect(sentLogs.map((r) => r.to)).toEqual(['pre-switch@example.com']);

    // And nothing more on the next tick: once each.
    const again = await sendDueWelcomes({ db: await database(), log, now: TICK + 60_000 });
    expect(again).toMatchObject({ sent: 0, skipped: 0, waiting: 0 });
    expect(outboxFor({ template: 'cohort-welcome' })).toHaveLength(2);
    expect((await enrollment('u_pre'))?.welcomeStatus).toBe('skipped');
  });
});

describe('the switch-on rule: an enrollment that existed when the switch came on is never mailed', () => {
  const SENDS_AT = Date.parse('2026-12-12T15:00:00Z'); // after the switch, after NOW: the cohort is not live yet
  const AFTER_SEND = Date.parse('2026-12-13T15:00:00Z');

  it('skips an earlier enrollment even when the cohort goes live after the switch, and never sends it later', async () => {
    await flag(true, ENABLED);
    await (await database()).update(cohorts).set({ welcomeSendsAt: SENDS_AT }).where(eq(cohorts.id, 'dec26'));
    await seedOwner('u_old', 'old@example.com', ENROLLED_EARLY);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);

    // Before the send time: the earlier enrollment is skipped at once, not left waiting; the new one waits.
    const first = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(first).toMatchObject({ sent: 0, skipped: 1, waiting: 1 });
    expect((await enrollment('u_old'))).toMatchObject({ welcomeStatus: 'skipped', welcomeError: 'enrolled_before_switch' });
    expect((await enrollment('u_new'))?.welcomeStatus ?? null).toBeNull();

    // After the send time: only the enrollment made after the switch is mailed.
    process.env.FIXED_NOW = new Date(AFTER_SEND).toISOString();
    const second = await sendDueWelcomes({ db: await database(), log, now: AFTER_SEND });
    expect(second).toMatchObject({ sent: 1, skipped: 0 });
    expect(outboxFor({ to: 'new@example.com', template: 'cohort-welcome' })).toHaveLength(1);
    expect(outboxFor({ to: 'old@example.com', template: 'cohort-welcome' })).toHaveLength(0);
    expect((await enrollment('u_old'))?.welcomeStatus).toBe('skipped');

    // And never on any later tick.
    const third = await sendDueWelcomes({ db: await database(), log, now: AFTER_SEND + 86_400_000 });
    expect(third).toMatchObject({ sent: 0, skipped: 0 });
    expect(outboxFor({ to: 'old@example.com', template: 'cohort-welcome' })).toHaveLength(0);
  });

  it('skips an enrollment made at the switch-on instant: only one made after it qualifies', async () => {
    await flag(true, ENABLED);
    await seedOwner('u_same', 'same@example.com', ENABLED);
    await seedOwner('u_after', 'after@example.com', ENABLED + 1);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out).toMatchObject({ sent: 1, skipped: 1 });
    expect((await enrollment('u_same'))?.welcomeStatus).toBe('skipped');
    expect((await enrollment('u_after'))?.welcomeStatus).toBe('sent');
    expect(outboxFor({ to: 'same@example.com', template: 'cohort-welcome' })).toHaveLength(0);
  });

  it('skips an earlier enrollment while the cohort is still waiting on the builder', async () => {
    await flag(true, ENABLED);
    await (await database()).delete(sessions).where(eq(sessions.cohortId, 'dec26'));
    await seedOwner('u_old', 'old@example.com', ENROLLED_EARLY);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out).toMatchObject({ sent: 0, skipped: 1, waiting: 1 });
    expect((await enrollment('u_old'))?.welcomeStatus).toBe('skipped');
    expect((await enrollment('u_new'))?.welcomeStatus ?? null).toBeNull();
  });

  it('treats someone who was enrolled before the switch and buys again after it as enrolled before', async () => {
    await flag(true, ENABLED);
    await seedOwner('u_back', 'back@example.com', ENROLLED_EARLY, false, 'ended');
    await seedPlan('plan_u_back_2', 'u_back', ENROLLED_LATE);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out).toMatchObject({ sent: 0, skipped: 1 });
    expect((await enrollment('u_back'))).toMatchObject({ welcomeStatus: 'skipped', enrolledAt: ENROLLED_EARLY });
    expect(outboxFor({ to: 'back@example.com', template: 'cohort-welcome' })).toHaveLength(0);
  });

  it('records the switch-on time on an on row that has none, and keeps it', async () => {
    await (await database()).insert(consoleFlags).values({ key: 'cohort_welcome_email', on: true, sensitive: false, updatedAt: ENABLED, updatedBy: 'st1' });
    await seedOwner('u_old', 'old@example.com', ENROLLED_EARLY);
    await seedOwner('u_new', 'new@example.com', ENROLLED_LATE);
    const out = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(out).toMatchObject({ sent: 1, skipped: 1 });
    const [row] = await (await database()).select().from(consoleFlags).where(eq(consoleFlags.key, 'cohort_welcome_email'));
    expect(row?.turnedOnAt).toBe(ENABLED);
  });
});

describe('the Console flip records the switch-on time', () => {
  let app: App;
  const T_ON = Date.parse('2026-12-09T15:00:00Z');
  const T_OFF = Date.parse('2026-12-09T20:00:00Z');
  const T_ON_AGAIN = Date.parse('2026-12-10T12:00:00Z');

  beforeEach(async () => {
    await app?.close();
    invalidateConsoleFlags();
    app = await build({ logger: false });
  });

  afterAll(async () => {
    await settleEmails();
    await settleObserved();
    await app?.close();
  });

  const flip = async (on: boolean, at: number) => {
    process.env.FIXED_NOW = new Date(at).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/api/console/flags/cohort_welcome_email',
      headers: { cookie: await app.signInAs('st1'), 'content-type': 'application/json' },
      payload: { on },
    });
    expect(res.statusCode).toBe(200);
    const [row] = await (await database()).select().from(consoleFlags).where(eq(consoleFlags.key, 'cohort_welcome_email'));
    return row;
  };

  it('stamps turned_on_at on, clears it off, re-stamps it on again, and mails only enrollments after the latest', async () => {
    expect(await flip(true, T_ON)).toMatchObject({ on: true, turnedOnAt: T_ON });
    // A flip to the state the flag already has changes nothing, so the switch-on time stays put.
    expect(await flip(true, T_ON + 60_000)).toMatchObject({ on: true, turnedOnAt: T_ON });

    await seedOwner('u_before', 'before@example.com', T_ON - 60_000);
    await seedOwner('u_after', 'after@example.com', T_ON + 60_000);
    const first = await sendDueWelcomes({ db: await database(), log, now: T_ON + 120_000 });
    expect(first).toMatchObject({ sent: 1, skipped: 1 });
    expect(outboxFor({ to: 'after@example.com', template: 'cohort-welcome' })).toHaveLength(1);
    expect(outboxFor({ to: 'before@example.com', template: 'cohort-welcome' })).toHaveLength(0);

    expect(await flip(false, T_OFF)).toMatchObject({ on: false, turnedOnAt: null });
    // Enrolled while the switch was off: it existed when the switch came back on, so it is never mailed.
    await seedOwner('u_while_off', 'off@example.com', T_OFF + 60_000);
    expect((await sendDueWelcomes({ db: await database(), log, now: T_OFF + 120_000 })).held).toBe(true);

    expect(await flip(true, T_ON_AGAIN)).toMatchObject({ on: true, turnedOnAt: T_ON_AGAIN });
    await seedOwner('u_new', 'new@example.com', T_ON_AGAIN + 60_000);
    const second = await sendDueWelcomes({ db: await database(), log, now: NOW });
    expect(second).toMatchObject({ sent: 1, skipped: 1 });
    expect((await enrollment('u_while_off'))).toMatchObject({ welcomeStatus: 'skipped', welcomeError: 'enrolled_before_switch' });
    expect(outboxFor({ to: 'off@example.com', template: 'cohort-welcome' })).toHaveLength(0);
    expect(outboxFor({ to: 'new@example.com', template: 'cohort-welcome' })).toHaveLength(1);
  });
});

describe('the test send', () => {
  let app: App;

  beforeEach(async () => {
    await app?.close();
    app = await build({ logger: false });
  });

  afterAll(async () => {
    await settleEmails();
    await settleObserved();
    await app?.close();
  });

  const post = async (payload: unknown) =>
    app.inject({
      method: 'POST',
      url: '/api/console/welcome/test',
      headers: { cookie: await app.signInAs('st1'), 'content-type': 'application/json' },
      payload: payload as object,
    });

  it('sends only to the allowlist and writes an audit row', async () => {
    const refused = await post({ to: 'pat@example.com', cohortId: 'dec26' });
    expect(refused.statusCode).toBe(403);
    const ok = await post({ to: WELCOME_TEST_ADDRESS, cohortId: 'dec26' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().subject).toContain('December 2026');
    expect(outboxFor({ to: WELCOME_TEST_ADDRESS, template: 'cohort-welcome' })).toHaveLength(1);
    await settleObserved();
    const d = await database();
    const audits = await d.select().from(auditLog).where(eq(auditLog.action, 'welcome.test_send'));
    expect(audits.map((a) => a.outcome).sort()).toEqual(['denied', 'ok']);
  });
});
