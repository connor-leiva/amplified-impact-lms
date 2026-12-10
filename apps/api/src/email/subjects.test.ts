// Phase 08 § 8.1's subject table. The type system already proves that every template has exactly
// one builder and that each builder takes that template's data (see the annotation on `SUBJECTS`),
// so these tests exist for the one thing a type cannot check: that the strings are the spec's
// strings.
//
// Every expectation below is written out as a literal rather than derived from `SUBJECTS`, which is
// the whole point — a test that built its expectation from the implementation would pass whatever
// the implementation said. If a subject is edited, exactly one of these fails and names it.
//
// Two of them guard characters that are invisible in a diff:
//   - `staff-invite` must carry U+2019 (’), not ASCII U+0027 (')
//   - the three session subjects must carry U+00B7 (·) with a space on each side
// An editor, a shell heredoc or an autocorrect pass flattening either one would ship an inbox
// subject that does not match the spec and would otherwise be invisible to review, so the code
// points are asserted numerically as well as inside the literals.
import { describe, it, expect } from 'vitest';
import { seedForDatabase } from '@ai/core';
import { SUBJECTS, TEMPLATE_NAMES, subjectFor } from './subjects';
import type { SubjectData, TemplateName } from './subjects';

/**
 * One valid payload per template, used by the whole-table sweeps below. Typed by the same map as
 * the builders, so a change to a subject's data shape fails here too rather than being silently
 * cast away.
 */
/** Session 3: Wed, Dec 9, 2026, 12:00 PM MT (1:00 PM CT), 75 minutes, as the seed has it. */
const S3_START = Date.parse('2026-12-09T12:00:00-07:00');
/** D-250: the reminders' time, Mountain Time first and Central Time after it. */
const S3_TIME = 'Wed, Dec 9, 12:00 to 1:15 PM MT / 1:00 to 2:15 PM CT';

const SAMPLE: { [K in TemplateName]: SubjectData[K] } = {
  'sign-in': {},
  'team-invite': { inviter: 'Alex Rivera', team: 'Northline Realty' },
  'staff-invite': {},
  announcement: { title: 'Session 4 moved' },
  'session-24h': { n: 3, title: 'The Living Database', start: S3_START, mins: 75 },
  'session-1h': { n: 3, title: 'The Living Database', start: S3_START, mins: 75 },
  'replay-ready': {},
  'build-reminder': { employee: 'Marketing AI Employee' },
  'weekly-digest': {},
  'set-password': {},
  'reset-password': {},
  'skill-purchase': { skillName: 'Recruiting Prep', variant: 'new' },
  'learner-invite': {},
  'learner-nudge': {},
  'cohort-welcome': { cohortName: 'December Cohort' },
  'week0-open': {},
};

describe('email subjects @g8', () => {
  // --- § 8.1's table, one assertion per row ------------------------------------------------

  it('builds the sign-in subject exactly as § 8.1 gives it', () => {
    expect(SUBJECTS['sign-in']({})).toBe('Your Amplified Impact sign-in link');
  });

  it('builds the team-invite subject exactly as § 8.1 gives it', () => {
    expect(SUBJECTS['team-invite']({ inviter: 'Alex Rivera', team: 'Northline Realty' })).toBe(
      'Alex Rivera invited you to Northline Realty on Amplified Impact',
    );
  });

  it('builds the staff-invite subject exactly as § 8.1 gives it', () => {
    expect(SUBJECTS['staff-invite']({})).toBe(
      'You’ve been added to the Amplified Impact admin console',
    );
  });

  it('builds the announcement subject as the announcement title, with nothing added', () => {
    // § 8.1's subject for `announcement` is `{title}` alone: no "Amplified Impact:" prefix, no
    // cohort name. The real seed's titles already read as subjects.
    expect(SUBJECTS.announcement({ title: 'Session 3 moved to Wed Dec 9 · 1:00 PM CT' })).toBe(
      'Session 3 moved to Wed Dec 9 · 1:00 PM CT',
    );
  });

  it('builds the session-24h subject as § 8.1 gives it, with the time in MT and CT (D-250)', () => {
    expect(SUBJECTS['session-24h']({ n: 3, title: 'The Living Database', start: S3_START, mins: 75 })).toBe(
      `Tomorrow: Session 3 · The Living Database · ${S3_TIME}`,
    );
  });

  it('builds the session-1h subject as § 8.1 gives it, with the time in MT and CT (D-250)', () => {
    expect(SUBJECTS['session-1h']({ n: 3, title: 'The Living Database', start: S3_START, mins: 75 })).toBe(
      `Starting in 1 hour: Session 3 · The Living Database · ${S3_TIME}`,
    );
  });

  it('names an office hour by its week, and shows the start alone with no length (D-250)', () => {
    expect(SUBJECTS['session-24h']({ n: 102, label: 'Week 2', title: 'Office Hours', start: S3_START })).toBe(
      'Tomorrow: Week 2 · Office Hours · Wed, Dec 9, 12:00 PM MT / 1:00 PM CT',
    );
  });

  it('builds the branded replay-ready email’s subject, one line for every session', () => {
    // The clapper board is U+1F3AC, and the rest is Title Case with no session in it: the card and the preview line
    // name the session (`replay-ready-html.ts`).
    expect(SUBJECTS['replay-ready']({})).toBe('🎬 The Replay Is Ready');
    expect(SUBJECTS['replay-ready']({}).codePointAt(0)).toBe(0x1f3ac);
    expect(SUBJECTS['replay-ready']({})).not.toMatch(/[–—]/);
  });

  it('builds the build-reminder subject exactly as § 8.1 gives it', () => {
    expect(SUBJECTS['build-reminder']({ employee: 'Marketing AI Employee' })).toBe(
      'Finish your Marketing AI Employee',
    );
  });

  it('builds the weekly-digest subject exactly as § 8.1 gives it', () => {
    expect(SUBJECTS['weekly-digest']({})).toBe('Your team this week');
  });

  // --- the characters a diff hides ---------------------------------------------------------

  it('spells You’ve with U+2019, not an ASCII apostrophe', () => {
    const subject = SUBJECTS['staff-invite']({});
    // Index 3 is the apostrophe in "You’ve". Asserted by code point because `'` and `’` are
    // indistinguishable in most review surfaces.
    expect(subject.codePointAt(3)).toBe(0x2019);
    expect(subject).not.toContain("'");
    expect(subject.startsWith('You’ve ')).toBe(true);
  });

  it('separates the session number from the title with a spaced U+00B7 middle dot', () => {
    const sessionSubjects = [
      SUBJECTS['session-24h'](SAMPLE['session-24h']),
      SUBJECTS['session-1h'](SAMPLE['session-1h']),
    ];
    for (const subject of sessionSubjects) {
      const at = subject.indexOf('·');
      expect(at, `no middle dot in "${subject}"`).toBeGreaterThan(-1);
      expect(subject.codePointAt(at)).toBe(0x00b7);
      // A space on each side. `·` with no spaces, or an en dash, hyphen or bullet instead, all
      // read as "close enough" in a diff and are all wrong.
      expect(subject[at - 1]).toBe(' ');
      expect(subject[at + 1]).toBe(' ');
      expect(subject).not.toMatch(/[-–—•]/);
    }
  });

  // --- the whole table at once --------------------------------------------------------------

  it('has one builder per template in § 8.1 and no others', () => {
    // The annotation on SUBJECTS makes both halves of this a typecheck failure already. It is
    // asserted at runtime too because the typecheck is what a hurried `// @ts-expect-error` can
    // silence, and because this is the list the deferred /api/test/outbox route will trust.
    expect(Object.keys(SUBJECTS).sort()).toEqual([...TEMPLATE_NAMES].sort());
    // § 8.1's nine, then D-132's two password links, the $37 skill email, D-247's two learner emails, the cohort
    // welcome, and the Week 0 Is Open email.
    expect(TEMPLATE_NAMES).toHaveLength(16);
    expect(new Set(TEMPLATE_NAMES).size).toBe(16);
  });

  it('names the Week 0 Is Open email as Connor approved it, with "December Cohort" literal', () => {
    expect(SUBJECTS['week0-open']({})).toBe('🎉 Welcome to the December Cohort: Week 0 Is Open');
    expect(SUBJECTS['week0-open']({})).not.toMatch(/[–—]/);
    expect(SUBJECTS['week0-open']({})).not.toContain('December 2026');
  });

  // R-5 Phase 4 (D-261, PLAN.md § 10.4): another cohort's subject uses its name without its year.
  it('names January’s Week 0 Is Open email by January’s name without its year', () => {
    expect(SUBJECTS['week0-open']({ cohortName: 'January 2027 Cohort' })).toBe('🎉 Welcome to the January Cohort: Week 0 Is Open');
    expect(SUBJECTS['week0-open']({ cohortName: 'Amplified AI Accelerator · January 2027' })).toBe('🎉 Welcome to the January Cohort: Week 0 Is Open');
    // December's own name gives December's line, word for word.
    expect(SUBJECTS['week0-open']({ cohortName: 'Amplified AI Accelerator · December 2026' })).toBe(SUBJECTS['week0-open']({}));
    expect(SUBJECTS['week0-open']({ cohortName: 'January 2027 Cohort' })).not.toMatch(/[–—]|2027/);
  });

  it('names D-247’s two learner emails: the invite as the set-password email, the nudge plainly', () => {
    expect(SUBJECTS['learner-invite']({})).toBe('Set your Amplified Impact password');
    expect(SUBJECTS['learner-nudge']({})).toBe('Pick up where you left off');
  });

  it('names the cohort welcome from the cohort, with its noun, as Connor wrote it', () => {
    // The cohort's stored name is "December 2026": the subject gives it its noun.
    expect(SUBJECTS['cohort-welcome']({ cohortName: 'December 2026' })).toBe('🎉 Welcome to the December 2026 Cohort: You’re In');
    // A name that already ends in "Cohort" is not given a second one.
    expect(SUBJECTS['cohort-welcome']({ cohortName: 'December Cohort' })).toBe('🎉 Welcome to the December Cohort: You’re In');
    // U+2019, as `staff-invite`'s "You’ve" and the Week 0 email's copy.
    expect([...SUBJECTS['cohort-welcome']({ cohortName: 'December 2026' })].map((c) => c.codePointAt(0)!)).toContain(0x2019);
    expect(SUBJECTS['cohort-welcome']({ cohortName: 'December 2026' })).not.toMatch(/[–—]/);
    // D-297: production stores the cohort as "Amplified AI Accelerator · December 2026". The subject names the cohort alone.
    for (const stored of ['Amplified AI Accelerator · December 2026', 'Amplified AI Accelerator · December 2026 Cohort', 'AMPLIFIED AI ACCELERATOR · December 2026']) {
      expect(SUBJECTS['cohort-welcome']({ cohortName: stored }), stored).toBe('🎉 Welcome to the December 2026 Cohort: You’re In');
    }
  });

  it('names the two password emails plainly (D-132)', () => {
    expect(SUBJECTS['set-password']({})).toBe('Set your Amplified Impact password');
    expect(SUBJECTS['reset-password']({})).toBe('Reset your Amplified Impact password');
  });

  it('leaves no § 8.1 placeholder uninterpolated', () => {
    // Catches the failure a "is it a non-empty string?" check would wave through: a builder that
    // returns its template verbatim, so a learner receives "Finish your {employee}".
    for (const template of TEMPLATE_NAMES) {
      const subject = subjectFor(template, SAMPLE[template]);
      expect(subject.length, template).toBeGreaterThan(0);
      expect(subject, template).not.toMatch(/[{}]/);
      expect(subject.trim(), template).toBe(subject);
    }
  });

  it('routes subjectFor through the same builders, so there is only one copy of the strings', () => {
    // Generic rather than a direct `SUBJECTS[template](SAMPLE[template])` in the loop: indexing a
    // map of differently-shaped callables with a union key gives TypeScript a union of signatures,
    // whose callable form takes the *intersection* of the parameters — so the direct form does not
    // typecheck even though it is sound. Narrowing to one K at a time is the fix.
    const bothWays = <K extends TemplateName>(template: K): [string, string] => [
      subjectFor(template, SAMPLE[template]),
      SUBJECTS[template](SAMPLE[template]),
    ];
    for (const template of TEMPLATE_NAMES) {
      const [viaHelper, viaRegistry] = bothWays(template);
      expect(viaHelper, template).toBe(viaRegistry);
    }
  });

  // --- against the real seed ----------------------------------------------------------------

  it('interpolates a real session row, not just hand-written test data', () => {
    // Gate 8 drives the scheduler at 2026-12-08T13:00 CT and expects `session-24h` for Session 3.
    // Pinning the subject to the seeded row proves `{n}` and `{title}` map to `Session.n` and
    // `Session.title` — a builder reading `session.id` or an index would pass every literal above
    // and produce "Session dec26-s3" here.
    const db = seedForDatabase('live');
    const s3 = db.sessions.find((s) => s.id === 'dec26-s3');
    expect(s3).toBeDefined();
    expect(subjectFor('session-24h', { n: s3!.n, title: s3!.title, start: s3!.start, mins: s3!.mins })).toBe(
      `Tomorrow: Session 3 · The Living Database · ${S3_TIME}`,
    );
    expect(subjectFor('session-1h', { n: s3!.n, title: s3!.title, start: s3!.start, mins: s3!.mins })).toBe(
      `Starting in 1 hour: Session 3 · The Living Database · ${S3_TIME}`,
    );
  });
});
