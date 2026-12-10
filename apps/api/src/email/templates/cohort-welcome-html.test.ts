// The cohort welcome in the Week 0 Is Open email's design (`cohort-welcome-html.ts`). Both outputs are snapshotted, and
// the rules are asserted on their own: the Week 0 email's parts and confetti, every time from an instant (MT first, CT
// after it; a July instant proves the zones are computed), Week 0's title and step count from data, the tour only when
// it is live, the set-password link only when there is one, the sign-in line under the button, no em dash, no
// "Operator". D-275: no task count in either version, and the late-buyer copy (Week 0's Due behind the owner) names no
// due date; the plain text says the same words as the HTML in every version.
import { describe, expect, it } from 'vitest';
import { SUPPORT_EMAIL } from '@ai/core/offer';
import { SKILL_EMAIL_LOGO_URL, WEEK0_CONFETTI_URL } from './branded-html';
import { COHORT_WELCOME_COPY, cohortWelcomeHtml, cohortWelcomeText } from './cohort-welcome-html';
import type { CohortWelcomeInput } from './cohort-welcome-html';
import { week0OpenHtml } from './week0-open-html';

const APP = 'https://learn.amplifiedimpact.io';
/** Mon, Nov 30, 2026, 12:00 PM MT / 1:00 PM CT. */
const DUE = Date.parse('2026-11-30T19:00:00Z');
/** Wed, Dec 2, 2026, 12:00 PM MT / 1:00 PM CT, 90 minutes. */
const BUILD = Date.parse('2026-12-02T19:00:00Z');
const LINK = 'https://learn.amplifiedimpact.io/set-password?token=tok_welcome_1';

const input = (over: Partial<CohortWelcomeInput> = {}): CohortWelcomeInput => ({
  cohortName: 'December 2026',
  firstName: 'Dana',
  week0DueAt: DUE,
  week0Title: 'Foundations',
  week0Steps: 8,
  week0DuePassed: false,
  tour: true,
  liveBuildAt: BUILD,
  liveBuildMins: 90,
  setPasswordUrl: null,
  appUrl: APP,
  ...over,
});
const html = cohortWelcomeHtml(input());
const text = cohortWelcomeText(input());
/** D-275: the late-buyer copy, for an owner Week 0's Due is behind (they enrolled after it, or it passed before the send). */
const late = (over: Partial<CohortWelcomeInput> = {}): CohortWelcomeInput => input({ week0DuePassed: true, ...over });
const lateHtml = cohortWelcomeHtml(late());
const lateText = cohortWelcomeText(late());

/** The page's text, tags dropped, as a reader sees it. */
const visible = (h: string): string =>
  h
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(?:span|a)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#847;|&zwnj;|&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

/** Every clock with its zone: each MT clock has the same time in CT after it, and no CT clock stands alone. */
function expectMtCt(s: string): void {
  const clocks = [...s.matchAll(/\b\d{1,2}:\d{2}(?: (?:AM|PM))?(?: to \d{1,2}:\d{2} (?:AM|PM))?(?: (MT|CT))?/g)];
  expect(clocks.length).toBeGreaterThan(0);
  for (let i = 0; i < clocks.length; i++) {
    const m = clocks[i]!;
    expect(m[1], m[0]).toBe('MT');
    const next = clocks[i + 1];
    expect(next?.[1], `${m[0]} has no CT after it`).toBe('CT');
    expect(s.slice((m.index ?? 0) + m[0].length, next!.index), m[0]).toMatch(/^ \/ (?:[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, )?$/);
    i += 1;
  }
}

describe('the cohort welcome: snapshots', () => {
  it('renders the HTML (tour live, no set-password link)', async () => {
    await expect(html).toMatchFileSnapshot('./__snapshots__/cohort-welcome.html');
  });
  it('renders the plain text (tour live, no set-password link)', async () => {
    await expect(text).toMatchFileSnapshot('./__snapshots__/cohort-welcome.txt');
  });
  it('renders the plain text with a set-password link and no tour yet', async () => {
    await expect(cohortWelcomeText(input({ tour: false, setPasswordUrl: LINK }))).toMatchFileSnapshot('./__snapshots__/cohort-welcome-link-no-tour.txt');
  });
});

// D-275: Connor's late-buyer copy, for an owner Week 0's Due is behind. Same design and parts; the preview line, the
// card's line and the Live Build box's line name no due date, and the baseline item names no task count.
describe('the cohort welcome: the late-buyer copy (D-275)', () => {
  it('renders the HTML (tour live, no set-password link)', async () => {
    await expect(lateHtml).toMatchFileSnapshot('./__snapshots__/cohort-welcome-late.html');
  });
  it('renders the plain text (tour live, no set-password link)', async () => {
    await expect(lateText).toMatchFileSnapshot('./__snapshots__/cohort-welcome-late.txt');
  });
  it('renders the HTML and the plain text with a set-password link and no tour yet', async () => {
    await expect(cohortWelcomeHtml(late({ tour: false, setPasswordUrl: LINK }))).toMatchFileSnapshot('./__snapshots__/cohort-welcome-late-link-no-tour.html');
    await expect(cohortWelcomeText(late({ tour: false, setPasswordUrl: LINK }))).toMatchFileSnapshot('./__snapshots__/cohort-welcome-late-link-no-tour.txt');
  });

  it('says Connor’s approved words, in order, in the Week 0 email’s parts', () => {
    const v = visible(lateHtml);
    const order = [
      'Amplified AI Accelerator · December 2026 Cohort',
      'Dana, You’re In!',
      'Welcome to the December 2026 Cohort. Your access to the Amplified AI Accelerator is live, Week 0 is already open, and we couldn’t be more excited to build with you.',
      'Start here Week 0 Is Open Week 0 gets you, your team and your AI ready, so you hit the ground running in Week 1. It’s already open, so start now and catch up before our first live build.',
      'Start Week 0',
      'Sign in, then click Week 0. If you still see the Skill Library, reload the page.',
      'Haven’t set a password yet? On the sign-in page, choose Email Me a Sign-In Link Instead and we’ll send you a secure link.',
      'What to Do First',
      '01 Watch How the LMS Works A quick tour of your new home for the Accelerator. It opens when you sign in, and it’s pinned at the top of Week 0. Watch it with your AI Implementer.',
      '02 Start Week 0 · Foundations Foundations is the Week 0 course, and it has eight steps. A few belong to the owner and a few belong to your AI Implementer.',
      '03 Invite Your AI Implementer Your AI Implementer is a person on your team, not software. Name them and send their invite.',
      '04 Start Your Time Baseline Time the work you already do. We’ll measure against it for the rest of the cohort.',
      'Mark your calendar Our First Live Build Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT Get as far as you can on Week 0 before then, so you and your AI Implementer can build your first hire live with the cohort.',
      'Here’s to the journey ahead. We can’t wait to see what you build. Connor and the Amplified Impact team',
      'Sign In',
      `Questions? Write to ${SUPPORT_EMAIL}.`,
      'Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.',
    ];
    let at = -1;
    for (const line of order) {
      const i = v.indexOf(line, at + 1);
      expect(i, line).toBeGreaterThan(at);
      at = i;
    }
    expect(lateHtml).toContain(`<title>Welcome to the December 2026 Cohort: You’re In</title>`);
    expect(lateHtml).toContain('<a href="https://learn.amplifiedimpact.io/learn/week/0" target="_blank"');
  });

  it('previews “Week 0 is already open”, not a due date', () => {
    expect(lateHtml).toContain('You’re in! Week 0 is already open. Start now so you’re ready for our first live build.&#847;');
    expect(COHORT_WELCOME_COPY.preheaderLate).toBe('You’re in! Week 0 is already open. Start now so you’re ready for our first live build.');
  });

  it('names no due date anywhere, and keeps the first live build’s time, MT first', () => {
    for (const out of [visible(lateHtml), lateText]) {
      expect(out).not.toMatch(/\bdue\b/i);
      expect(out).not.toContain('Nov 30');
      expect(out).not.toContain('Finish Week 0 by');
      expect(out).toContain('Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT');
      expectMtCt(out);
    }
    expect(lateHtml).toContain('<span style="white-space:nowrap;">Wed, Dec 2, 12:00 to 1:30 PM MT</span> / <span style="white-space:nowrap;">1:00 to 2:30 PM CT</span>');
  });

  it('keeps the design: the Week 0 email’s shell, the wordmark and the confetti GIF, and only three lines differ', () => {
    const shellOf = (h: string) => h.slice(h.indexOf('<meta charset'), h.indexOf('<title>')) + h.slice(h.indexOf('</title>'), h.indexOf('opacity:0;">'));
    expect(shellOf(lateHtml)).toBe(shellOf(html));
    expect([...lateHtml.matchAll(/<img\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1])).toEqual([SKILL_EMAIL_LOGO_URL, WEEK0_CONFETTI_URL]);
    expect(lateHtml).toContain('class="ai-gif"');
    // Line for line, the two versions differ only where Week 0's due date was: the preview, the card's line, the box's line.
    const a = html.split('\n');
    const b = lateHtml.split('\n');
    expect(b).toHaveLength(a.length);
    const diff = a.flatMap((line, i) => (line === b[i] ? [] : [b[i]!]));
    expect(diff).toHaveLength(3);
    expect(diff[0]).toContain('Week 0 is already open. Start now so you’re ready for our first live build.');
    expect(diff[1]).toContain('It’s already open, so start now and catch up before our first live build.');
    expect(diff[2]).toContain('Get as far as you can on Week 0 before then');
  });

  it('numbers the list from the tour: without it the rest move up', () => {
    const none = cohortWelcomeText(late({ tour: false }));
    expect(none).not.toContain('How the LMS Works');
    expect(none).toContain('01 Start Week 0 · Foundations');
    expect(none).toContain('02 Invite Your AI Implementer');
    expect(none).toContain('03 Start Your Time Baseline');
    expect(lateText).toContain('01 Watch How the LMS Works');
    expect(lateText).toContain('04 Start Your Time Baseline');
  });

  it('keeps the set-password line, or the sign-in line, exactly as the current copy has it', () => {
    const linked = cohortWelcomeHtml(late({ setPasswordUrl: LINK }));
    expect(linked).toContain(`First time signing in? <a href="${LINK}" style="color:#1f4d40; text-decoration:underline;">Set Your Password</a> first. This link works once and expires in 72 hours.`);
    expect(linked).not.toContain('Haven’t set a password yet?');
    expect(lateHtml).not.toContain('Set Your Password');
    expect(visible(lateHtml)).toContain('Haven’t set a password yet? On the sign-in page, choose Email Me a Sign-In Link Instead and we’ll send you a secure link.');
    expect(cohortWelcomeText(late({ setPasswordUrl: LINK }))).toContain(`First time signing in? Set Your Password first: ${LINK}\nThis link works once and expires in 72 hours.`);
  });

  it('reads the cohort, the name, the title, the steps and the live build from data, not a typed day', () => {
    const jan = late({ cohortName: 'January 2027 Cohort', firstName: '', week0Title: 'Get Ready', week0Steps: 7, week0DueAt: Date.parse('2027-01-02T19:00:00Z'), liveBuildAt: Date.parse('2027-01-05T19:00:00Z') });
    const t = cohortWelcomeText(jan);
    expect(t.startsWith('You’re In!\n')).toBe(true);
    expect(t).toContain('Amplified AI Accelerator · January 2027 Cohort');
    expect(t).toContain('Start Week 0 · Get Ready: Get Ready is the Week 0 course, and it has seven steps.');
    expect(t).toContain('Tue, Jan 5, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT');
    expect(`${t}${cohortWelcomeHtml(jan)}`).not.toMatch(/December|Dec 2|\beight\b/);
  });
});

// The plain text is the HTML's words: every line of the text, its URLs aside, is in the HTML as a reader sees it, in
// every version (current and late, tour on and off, set-password link or sign-in line).
describe('the cohort welcome: the plain text says what the HTML says', () => {
  /** Words only: URLs, the colon a text line puts after a title or before a URL, and sentence stops dropped. */
  const words = (s: string): string => s.replace(/https?:\/\/\S+/g, ' ').replace(/[:.](?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  for (const duePassed of [false, true]) {
    for (const tour of [true, false]) {
      for (const setPasswordUrl of [null, LINK]) {
        it(`${duePassed ? 'late' : 'current'} copy, tour ${tour ? 'on' : 'off'}, ${setPasswordUrl ? 'set-password link' : 'sign-in line'}`, () => {
          const at = input({ week0DuePassed: duePassed, tour, setPasswordUrl });
          const v = words(visible(cohortWelcomeHtml(at)));
          const lines = cohortWelcomeText(at).split('\n').map(words).filter(Boolean);
          expect(lines.length).toBeGreaterThan(20);
          for (const line of lines) expect(v, line).toContain(line);
        });
      }
    }
  }
});

// R-5 Phase 4 (D-261, PLAN.md § 10.4): January's, beside December's, which stays as it is: its name, its Week 0 due
// date (Sat, Jan 2, 2027 at 12:00 PM MT, from its run) and its first live build (Tue, Jan 5).
describe('the cohort welcome: January’s snapshots, beside December’s', () => {
  const JAN = input({ cohortName: 'January 2027 Cohort', week0DueAt: Date.parse('2027-01-02T19:00:00Z'), liveBuildAt: Date.parse('2027-01-05T19:00:00Z') });
  it('renders the HTML', async () => {
    await expect(cohortWelcomeHtml(JAN)).toMatchFileSnapshot('./__snapshots__/cohort-welcome-january.html');
  });
  it('renders the plain text', async () => {
    await expect(cohortWelcomeText(JAN)).toMatchFileSnapshot('./__snapshots__/cohort-welcome-january.txt');
  });
  it('names January, never December', () => {
    expect(visible(cohortWelcomeHtml(JAN))).toContain('January 2027 Cohort');
    expect(cohortWelcomeHtml(JAN)).not.toContain('December');
    expect(cohortWelcomeText(JAN)).not.toContain('December');
  });
});

describe('the cohort welcome: the Week 0 Is Open email’s document', () => {
  it('shares that email’s head, panel, dark band, wordmark and confetti row', () => {
    const shellOf = (h: string) => h.slice(h.indexOf('<meta charset'), h.indexOf('<title>')) + h.slice(h.indexOf('</title>'), h.indexOf('opacity:0;">'));
    const week0 = week0OpenHtml({ firstName: 'Dana', week0DueAt: DUE, liveBuildAt: BUILD, liveBuildMins: 90, appUrl: APP });
    expect(shellOf(html)).toBe(shellOf(week0));
    const srcs = [...html.matchAll(/<img\b[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]);
    expect(srcs).toEqual([SKILL_EMAIL_LOGO_URL, WEEK0_CONFETTI_URL]);
    expect(WEEK0_CONFETTI_URL).toBe('https://learn.amplifiedimpact.io/brand/week0-confetti.gif');
    expect(html).toContain(
      `<img class="ai-gif" src="${WEEK0_CONFETTI_URL}" width="600" height="200" alt="Confetti popping to welcome you to the December 2026 Cohort" style="display:block; width:600px; max-width:100%; height:auto; border:0;`,
    );
    expect(html).toContain('.ai-panel { width:100% !important;');
    expect(html).toContain('<table role="presentation" class="ai-panel" width="600"');
  });

  it('reads in order: band, card, button, the two lines under it, the list, the Live Build box, the sign-off, the footer', () => {
    const v = visible(html);
    const order = [
      'Amplified AI Accelerator · December 2026 Cohort',
      'Dana, You’re In!',
      'Welcome to the December 2026 Cohort. Your access to the Amplified AI Accelerator is live, Week 0 is already open',
      'Start here Week 0 Is Open',
      'Start Week 0',
      'Sign in, then click Week 0. If you still see the Skill Library, reload the page.',
      'Haven’t set a password yet?',
      'What to Do First',
      'Mark your calendar Our First Live Build',
      'Here’s to the journey ahead. We can’t wait to see what you build. Connor and the Amplified Impact team',
      'Sign In',
      `Questions? Write to ${SUPPORT_EMAIL}.`,
      'Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.',
    ];
    let at = -1;
    for (const line of order) {
      const i = v.indexOf(line, at + 1);
      expect(i, line).toBeGreaterThan(at);
      at = i;
    }
    expect(html).toContain('<a href="https://learn.amplifiedimpact.io/learn/week/0" target="_blank"');
    expect(html).toContain(`<title>Welcome to the December 2026 Cohort: You’re In</title>`);
  });

  it('drops the name from the heading when there is none, and escapes one that has markup', () => {
    expect(visible(cohortWelcomeHtml(input({ firstName: ' ' })))).toContain(' You’re In! Welcome to the December 2026 Cohort.');
    expect(cohortWelcomeText(input({ firstName: '' })).startsWith('You’re In!\n')).toBe(true);
    expect(cohortWelcomeHtml(input({ firstName: '<b>' }))).toContain('&lt;b&gt;, You’re In!');
  });
});

describe('the cohort welcome: times from instants, MT first', () => {
  it('says Week 0 is due Mon, Nov 30, 2026 at 12:00 PM MT / 1:00 PM CT, from 2026-11-30T19:00:00Z', () => {
    expect(visible(html)).toContain('It’s due Mon, Nov 30, 2026 at 12:00 PM MT / 1:00 PM CT.');
    expect(html).toContain('You’re in! Week 0 is open, and it’s due Mon, Nov 30 at 12:00 PM MT / 1:00 PM CT.&#847;');
  });

  it('shows the first live build as Wed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT, each half on one line', () => {
    expect(html).toContain('<span style="white-space:nowrap;">Wed, Dec 2, 12:00 to 1:30 PM MT</span> / <span style="white-space:nowrap;">1:00 to 2:30 PM CT</span>');
    expect(html).toContain('<span style="white-space:nowrap;">Mon, Nov 30, 2026 at 12:00 PM MT</span> / <span style="white-space:nowrap;">1:00 PM CT</span>');
    expect(text).toContain('Our First Live Build\nWed, Dec 2, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT\nFinish Week 0 by Mon, Nov 30,');
  });

  it('puts MT / CT, MT first, on every clock in the HTML and the text', () => {
    expectMtCt(visible(html));
    expectMtCt(text);
  });

  it('computes each zone from the instant: a July date is daylight time in both, not a fixed offset', () => {
    const july = cohortWelcomeText(input({ week0DueAt: Date.parse('2027-07-12T18:00:00Z'), liveBuildAt: Date.parse('2027-07-14T18:00:00Z') }));
    expect(july).toContain('It’s due Mon, Jul 12, 2027 at 12:00 PM MT / 1:00 PM CT.');
    expect(july).toContain('Wed, Jul 14, 12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT');
    expect(july).toContain('Finish Week 0 by Mon, Jul 12,');
    expectMtCt(july);
  });
});

describe('the cohort welcome: from data, not typed', () => {
  it('names the cohort with its noun everywhere, and never twice', () => {
    expect(visible(html)).not.toMatch(/December 2026(?! Cohort)/);
    expect(visible(cohortWelcomeHtml(input({ cohortName: 'December Cohort' })))).not.toContain('Cohort Cohort');
  });

  it('counts Week 0’s steps from the stored course, in words', () => {
    expect(text).toContain('Start Week 0 · Foundations: Foundations is the Week 0 course, and it has eight steps.');
    const other = cohortWelcomeText(input({ week0Steps: 7, week0Title: 'Get Ready' }));
    expect(other).toContain('Start Week 0 · Get Ready: Get Ready is the Week 0 course, and it has seven steps.');
    expect(other).not.toContain('Foundations');
  });

  it('names no task count: the baseline item is Connor’s, the same in both versions (D-275)', () => {
    const item = 'Start Your Time Baseline: Time the work you already do. We’ll measure against it for the rest of the cohort.';
    for (const late of [false, true]) {
      const t = cohortWelcomeText(input({ week0DuePassed: late }));
      const h = cohortWelcomeHtml(input({ week0DuePassed: late }));
      expect(t).toContain(`04 ${item}`);
      expect(visible(h)).toContain(`04 ${item.replace(':', '')}`);
      expect(`${t}${visible(h)}`).not.toMatch(/\b(?:one|two|three|four|five|six|seven|nine|ten|\d+) tasks\b/i);
      expect(`${t}${h}`).not.toContain('Time Your');
    }
  });

  it('mentions the How the LMS Works tour first, only when it is live (D-252)', () => {
    expect(text).toContain('01 Watch How the LMS Works: A quick tour of your new home for the Accelerator. It opens when you sign in, and it’s pinned at the top of Week 0. Watch it with your AI Implementer.');
    expect(text).toContain('02 Start Week 0 · Foundations');
    const none = cohortWelcomeText(input({ tour: false }));
    expect(none).not.toContain('How the LMS Works');
    expect(none).toContain('01 Start Week 0 · Foundations');
    expect(none).toContain('03 Start Your Time Baseline');
  });

  it('gives a set-password link only when there is one, with its life from the token’s TTL', () => {
    const linked = cohortWelcomeHtml(input({ setPasswordUrl: LINK }));
    expect(linked).toContain(`First time signing in? <a href="${LINK}" style="color:#1f4d40; text-decoration:underline;">Set Your Password</a> first. This link works once and expires in 72 hours.`);
    expect(linked).not.toContain('Haven’t set a password yet?');
    expect(html).not.toContain('Set Your Password');
    expect(cohortWelcomeText(input({ setPasswordUrl: LINK }))).toContain(`First time signing in? Set Your Password first: ${LINK}\nThis link works once and expires in 72 hours.`);
  });
});

// D-297: production stores the cohort as "Amplified AI Accelerator · December 2026". The eyebrow and the intro say the
// program themselves, so the welcome said it twice in the eyebrow, and once too often in the subject, the <title>, the
// intro, the confetti's alt text and the enrollment note.
describe('the cohort welcome: the cohort is named once, whatever its stored name leads with (D-297)', () => {
  const STORED = [
    'Amplified AI Accelerator · December 2026',
    'Amplified AI Accelerator · December 2026 Cohort',
    'Amplified AI Accelerator · Amplified AI Accelerator · December 2026',
    'AMPLIFIED AI ACCELERATOR · December 2026',
    'Amplified AI Accelerator - December 2026',
  ];

  it('is the same email, byte for byte, as for the cohort’s own name, in every version', () => {
    for (const cohortName of STORED) {
      expect(cohortWelcomeHtml(input({ cohortName })), cohortName).toBe(html);
      expect(cohortWelcomeText(input({ cohortName })), cohortName).toBe(text);
      expect(cohortWelcomeHtml(late({ cohortName })), cohortName).toBe(lateHtml);
      expect(cohortWelcomeText(late({ cohortName })), cohortName).toBe(lateText);
    }
  });

  it('says the program once in the eyebrow and once in the intro, and nowhere else', () => {
    for (const cohortName of STORED) {
      const t = cohortWelcomeText(input({ cohortName })).split('\n');
      expect(t[2], cohortName).toBe('Amplified AI Accelerator · December 2026 Cohort');
      expect(t[4], cohortName).toBe(
        'Welcome to the December 2026 Cohort. Your access to the Amplified AI Accelerator is live, Week 0 is already open, and we couldn’t be more excited to build with you.',
      );
      expect(t.at(-1), cohortName).toBe('Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.');
      expect(t.join('\n').match(/Amplified AI Accelerator/gi), cohortName).toHaveLength(2);
      const h = cohortWelcomeHtml(input({ cohortName }));
      expect(h, cohortName).toContain('<title>Welcome to the December 2026 Cohort: You’re In</title>');
      expect(h, cohortName).toContain('alt="Confetti popping to welcome you to the December 2026 Cohort"');
      expect(visible(h).match(/Amplified AI Accelerator/gi), cohortName).toHaveLength(2);
    }
  });

  it('names another cohort the same way', () => {
    const jan = { week0DueAt: Date.parse('2027-01-02T19:00:00Z'), liveBuildAt: Date.parse('2027-01-05T19:00:00Z') };
    expect(cohortWelcomeHtml(input({ ...jan, cohortName: 'Amplified AI Accelerator · January 2027' }))).toBe(cohortWelcomeHtml(input({ ...jan, cohortName: 'January 2027 Cohort' })));
    expect(cohortWelcomeText(input({ ...jan, cohortName: 'Amplified AI Accelerator · January 2027' })).split('\n')[2]).toBe('Amplified AI Accelerator · January 2027 Cohort');
  });
});

describe('the cohort welcome: copy rules', () => {
  it('has no em dash or en dash, never says Operator, and none of the banned lines', () => {
    for (const out of [html, text, cohortWelcomeHtml(input({ tour: false, setPasswordUrl: LINK })), lateHtml, lateText, cohortWelcomeHtml(input({ week0DuePassed: true, tour: false, setPasswordUrl: LINK }))]) {
      expect(out).not.toMatch(/[–—]|&mdash;|&ndash;/);
      expect(out).not.toMatch(/\bOperator\b/);
      expect(out).not.toMatch(/industry standard/i);
      expect(out).not.toContain('100 agents, 700+ homes a year');
    }
    expect(text).toContain('Invite Your AI Implementer');
  });

  it('heads in Title Case', () => {
    const C = COHORT_WELCOME_COPY;
    for (const h of [C.heading('Dana'), C.cardTitle, C.listHeading, C.buildTitle, C.button, C.tour.title, C.startWeek0('Foundations', 8).title, C.invite.title, C.baseline.title]) {
      for (const word of h.replace(/[^A-Za-z0-9’ ]/g, ' ').split(/\s+/).filter(Boolean)) {
        if (['to', 'the', 'of', 'by', 'a'].includes(word)) continue;
        expect(word[0], `${h}: ${word}`).toBe(word[0]!.toUpperCase());
      }
    }
  });
});
