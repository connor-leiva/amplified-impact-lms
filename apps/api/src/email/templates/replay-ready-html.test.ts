// The replay-ready email in the learner emails' branded design (`replay-ready-html.ts`). Both outputs are snapshotted
// (with highlights and an office hour; and with neither), and the rules are asserted on their own: the exact copy, the
// branded parts and no confetti, the Watch Replay button to the AI Employee page and View the Session to /sessions,
// Session Highlights only when there are some (the letter's lead-in line too), the third list item and the dark box only
// with an office hour, "Today" for one on the send's day, every clock MT first and CT after it, escaping of everything
// staff typed, no em dash, no Zoom link, and the plain text saying what the HTML says. D-297: the opening (the intro and
// the letter's first paragraph) is one of Connor's six pairs, picked from the session, and the cohort is named once even
// when its stored name leads with the program's.
import { describe, expect, it } from 'vitest';
import { SUPPORT_EMAIL } from '@ai/core/offer';
import { SKILL_EMAIL_LOGO_URL, WEEK0_CONFETTI_URL } from './branded-html';
import { REPLAY_READY_COPY, REPLAY_READY_OPENINGS, replayOpening, replayOpeningIndex, replayReadyHtml, replayReadyText } from './replay-ready-html';
import type { ReplayReadyInput } from './replay-ready-html';
import { SUBJECTS } from '../subjects';

const APP = 'https://learn.amplifiedimpact.io';
/** Thu, Dec 3, 2026, 12:00 PM MT / 1:00 PM CT, 60 minutes: the week's office hour. */
const OH = Date.parse('2026-12-03T19:00:00Z');

const HIGHLIGHTS = [
  'We built a speed-to-lead text that goes out in under a minute.',
  'Dana’s team cut their follow-up time in half on the first try.',
  'The <b>exact</b> prompt & the checklist are on the page.',
];

const input = (over: Partial<ReplayReadyInput> = {}): ReplayReadyInput => ({
  n: 2,
  title: 'Speed to Lead',
  cohortName: 'December 2026',
  employee: 'Sales AI Employee',
  moduleId: 'sales',
  week: 2,
  firstName: 'Dana',
  highlights: HIGHLIGHTS,
  officeHours: { title: 'Week 2 Office Hours', start: OH, mins: 60, today: false },
  appUrl: APP,
  ...over,
});
const html = replayReadyHtml(input());
const text = replayReadyText(input());
const bare = (over: Partial<ReplayReadyInput> = {}) => input({ highlights: [], officeHours: null, ...over });
const bareHtml = replayReadyHtml(bare());
const bareText = replayReadyText(bare());
/** The sample is Week 2's build, so it reads the second opening (D-297). */
const OPENING = replayOpening(input());

/** The page's text, tags dropped, as a reader sees it. */
const visible = (h: string): string =>
  h
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(?:span|a|b)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#847;|&zwnj;|&nbsp;/g, ' ')
    .replace(/&#9679;/g, '•')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

const hrefs = (h: string): string[] => [...h.matchAll(/\shref="([^"]*)"/g)].map((m) => m[1]!);

describe('the replay-ready email: snapshots', () => {
  it('renders the HTML with highlights and an office hour', async () => {
    await expect(html).toMatchFileSnapshot('./__snapshots__/replay-ready.html');
  });
  it('renders the plain text with highlights and an office hour', async () => {
    await expect(text).toMatchFileSnapshot('./__snapshots__/replay-ready.txt');
  });
  it('renders the HTML with no highlights and no office hour', async () => {
    await expect(bareHtml).toMatchFileSnapshot('./__snapshots__/replay-ready-bare.html');
  });
  it('renders the plain text with no highlights and no office hour', async () => {
    await expect(bareText).toMatchFileSnapshot('./__snapshots__/replay-ready-bare.txt');
  });
  // D-297: the week after, so two weeks in a row are on file. The samples above are Week 2's (the second opening);
  // these are Week 3's (the third), and nothing but the opening, the session and the week's number differs.
  it('renders the next week’s HTML with the next opening', async () => {
    await expect(replayReadyHtml(input({ n: 3, week: 3, title: 'The Living Database' }))).toMatchFileSnapshot('./__snapshots__/replay-ready-week-3.html');
  });
  it('renders the next week’s plain text with the next opening', async () => {
    await expect(replayReadyText(input({ n: 3, week: 3, title: 'The Living Database' }))).toMatchFileSnapshot('./__snapshots__/replay-ready-week-3.txt');
  });
});

describe('the replay-ready email: copy', () => {
  it('has the subject, and the subject without its emoji as the <title>', () => {
    expect(SUBJECTS['replay-ready']({})).toBe('🎬 The Replay Is Ready');
    expect(REPLAY_READY_COPY.subject).toBe(SUBJECTS['replay-ready']({}));
    expect(html).toContain('<title>The Replay Is Ready</title>');
  });

  it('has the preview line, the eyebrow, the heading and the intro', () => {
    const v = visible(html);
    expect(html).toContain('>The Session 2 replay is up. Watch it, then bring your questions.&#847;');
    expect(v).toContain('Amplified AI Accelerator · December 2026 Cohort');
    expect(v).toContain('Dana, The Replay Is Ready');
    expect(v).toContain(
      'Speed to Lead is a wrap, and the replay is ready whenever you are. I loved building this one with you, and I can’t wait to see what you do with it this week.',
    );
  });

  it('opens the letter with the reader’s name, a warm paragraph, and the highlights’ lead-in', () => {
    const v = visible(html);
    expect(v).toContain(
      'Hi Dana, I always leave these live builds fired up, and this one was right up there with the best of them. Pull up the replay when you have a quiet block, pause as often as you like, and build your version step by step. ' +
        'Here are a few highlights from the session to bring back the big moments.',
    );
    // Two or three sentences each, in the welcome's voice.
    for (const o of REPLAY_READY_OPENINGS) expect([2, 3], o.letter).toContain(o.letter.split(/(?<=[.!?])\s+/).length);
  });

  it('shows the session on the card, the Watch Replay button to its AI Employee page, and the small print', () => {
    const v = visible(html);
    expect(html).toContain('>Session 2</div>');
    expect(html).toContain('>Speed to Lead</div>');
    expect(v).toContain('The replay is on the Sales AI Employee page.');
    expect(html).toContain(`<a href="${APP}/employees/sales" target="_blank"`);
    expect(html).toContain('>Watch Replay</a>');
    expect(v).toContain('The replay opens in Zoom in a new tab.');
  });

  it('lists every highlight under Session Highlights, escaped', () => {
    const v = visible(html);
    expect(v).toContain(`Session Highlights • ${HIGHLIGHTS[0]} • ${HIGHLIGHTS[1]} • ${HIGHLIGHTS[2]}`);
    expect(html).toContain('The &lt;b&gt;exact&lt;/b&gt; prompt &amp; the checklist are on the page.');
    expect(html).not.toContain('<b>exact</b>');
  });

  it('lists What to Do Next, with office hours third', () => {
    const v = visible(html);
    expect(v).toContain(
      'What to Do Next 01 Watch the Replay Catch anything you missed, pause wherever you need to, and build along at your own pace. ' +
        '02 Keep Going in Week 2 Pick up your next steps in Week 2, so your build is ready for our next live session. ' +
        '03 Come to Office Hours Get your questions answered live, so nothing slows your build down this week.',
    );
  });

  it('shows the office hour in the dark box, MT first and CT after it, with View the Session to /sessions', () => {
    const v = visible(html);
    expect(v).toContain(
      'Mark your calendar Week 2 Office Hours Thu, Dec 3, 12:00 to 1:00 PM MT / 1:00 to 2:00 PM CT ' +
        'Bring your questions and whatever you’re working on. We’ll get you unstuck and keep your build moving. View the Session',
    );
    expect(html).toContain('<span style="white-space:nowrap;">Thu, Dec 3, 12:00 to 1:00 PM MT</span> / <span style="white-space:nowrap;">1:00 to 2:00 PM CT</span>');
    expect(html).toContain(`<a href="${APP}/sessions" target="_blank"`);
    expect(html).toContain('>View the Session</a>');
  });

  it('says Today for an office hour on the send’s own day', () => {
    const today = replayReadyHtml(input({ officeHours: { title: 'Office Hours', start: OH, mins: 60, today: true } }));
    expect(visible(today)).toContain('Office Hours Today, 12:00 to 1:00 PM MT / 1:00 to 2:00 PM CT');
    expect(today).not.toContain('Thu, Dec 3');
    expect(replayReadyText(input({ officeHours: { title: 'Office Hours', start: OH, mins: 60, today: true } }))).toContain(
      'Today, 12:00 to 1:00 PM MT / 1:00 to 2:00 PM CT',
    );
  });

  it('computes each zone from the instant: a July office hour is MDT and CDT', () => {
    const july = Date.parse('2027-07-08T18:00:00Z');
    expect(visible(replayReadyHtml(input({ officeHours: { title: 'Office Hours', start: july, mins: 60, today: false } })))).toContain(
      'Thu, Jul 8, 12:00 to 1:00 PM MT / 1:00 to 2:00 PM CT',
    );
  });

  it('signs off from Connor and the team, with the footer’s Sign In, support address and enrollment note', () => {
    const v = visible(html);
    expect(v).toContain('Here’s to the journey ahead. We can’t wait to see what you build. Connor and the Amplified Impact team');
    expect(html).toContain('>Sign In</a>');
    expect(html).toContain(`mailto:${SUPPORT_EMAIL}`);
    expect(v).toContain('Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.');
  });
});

describe('the replay-ready email: what comes and goes with the data', () => {
  it('hides Session Highlights, and the letter’s lead-in, with no highlights', () => {
    expect(bareHtml).not.toContain('Session Highlights');
    expect(bareHtml).not.toContain(REPLAY_READY_COPY.highlightsLead);
    expect(bareText).not.toContain('Session Highlights');
    expect(bareText).not.toContain(REPLAY_READY_COPY.highlightsLead);
    // Blank lines are no highlights.
    expect(replayReadyHtml(input({ highlights: ['  ', ''] }))).not.toContain('Session Highlights');
  });

  it('has no third item, no dark box and no View the Session without an office hour', () => {
    expect(bareHtml).not.toContain('Come to Office Hours');
    expect(bareHtml).not.toContain('Mark your calendar');
    expect(bareHtml).not.toContain('View the Session');
    expect(bareHtml).not.toContain('/sessions');
    expect(bareText).not.toContain('03 ');
    // The one link into the app is Watch Replay; the others are the wordmark and Sign In (the origin alone) and support.
    expect(hrefs(bareHtml).filter((h) => h.startsWith(`${APP}/`))).toEqual([`${APP}/employees/sales`]);
  });

  it('greets a reader with no name without one', () => {
    const anon = input({ firstName: '' });
    expect(visible(replayReadyHtml(anon))).toContain('The Replay Is Ready');
    expect(visible(replayReadyHtml(anon))).not.toContain(', The Replay Is Ready');
    expect(visible(replayReadyHtml(anon))).toContain(`Hi, ${OPENING.letter}`);
    expect(replayReadyText(anon).split('\n')[0]).toBe('The Replay Is Ready');
  });

  it('names an office hour’s replay by its week', () => {
    const oh = replayReadyHtml(input({ n: 102, label: 'Week 2', title: 'Office Hours' }));
    expect(oh).toContain('>The Week 2 replay is up. Watch it, then bring your questions.');
    expect(oh).toContain('>Week 2</div>');
    expect(replayReadyText(input({ n: 102, label: 'Week 2', title: 'Office Hours' }))).toContain('Week 2 · Office Hours');
  });

  it('names the week it is given, else the session’s number', () => {
    expect(visible(replayReadyHtml(input({ n: 5, week: 3 })))).toContain('02 Keep Going in Week 3');
    const { week: _week, ...noWeek } = input({ n: 4 });
    expect(visible(replayReadyHtml(noWeek))).toContain('02 Keep Going in Week 4');
  });

  it('names the program alone, with no enrollment note, when no cohort is given', () => {
    const { cohortName: _c, ...noCohort } = input();
    const h = replayReadyHtml(noCohort);
    expect(h).toContain('Amplified AI Accelerator\n');
    expect(h).not.toContain('enrolled in');
    expect(replayReadyText(noCohort)).not.toContain('enrolled in');
  });

  it('escapes what staff typed: the session, the module, the cohort and the office hour', () => {
    const h = replayReadyHtml(
      input({ title: 'Q&A <Live>', employee: 'Ops & <Admin>', cohortName: 'Jan <2027>', officeHours: { title: 'OH & <Q>', start: OH, mins: 60, today: false } }),
    );
    expect(h).toContain('Q&amp;A &lt;Live&gt;');
    expect(h).toContain('Ops &amp; &lt;Admin&gt;');
    expect(h).toContain('Jan &lt;2027&gt; Cohort');
    expect(h).toContain('OH &amp; &lt;Q&gt;');
    expect(h).not.toMatch(/<(Live|Admin|2027|Q)>/);
  });
});

describe('the replay-ready email: the house rules', () => {
  it('is the branded document: the wordmark, the dark band, the dark button, and no confetti', () => {
    expect(html).toContain(SKILL_EMAIL_LOGO_URL);
    expect(html).toContain('background-color:#0a0d0c; padding:44px 40px 0 40px;');
    expect(html).not.toContain(WEEK0_CONFETTI_URL);
    expect(html).not.toContain('ai-gif');
  });

  it('has no em dash and no Zoom link, in either version', () => {
    for (const out of [html, text, bareHtml, bareText]) {
      expect(out).not.toContain('—');
      expect(out).not.toContain('&mdash;');
      expect(out).not.toContain('zoom.us');
    }
  });

  it('makes every link absolute', () => {
    for (const href of hrefs(html)) expect(href).toMatch(/^(https:\/\/|mailto:)/);
  });

  it('says in plain text what the HTML says', () => {
    expect(text.split('\n').slice(0, 5)).toEqual(['Dana, The Replay Is Ready', '', 'Amplified AI Accelerator · December 2026 Cohort', '', OPENING.intro('Speed to Lead')]);
    for (const line of [
      'Hi Dana,',
      OPENING.letter,
      REPLAY_READY_COPY.highlightsLead,
      'Session 2 · Speed to Lead',
      'The replay is on the Sales AI Employee page.',
      `Watch Replay: ${APP}/employees/sales`,
      'The replay opens in Zoom in a new tab.',
      'Session Highlights',
      ...HIGHLIGHTS.map((h) => `- ${h}`),
      'What to Do Next',
      '01 Watch the Replay: Catch anything you missed, pause wherever you need to, and build along at your own pace.',
      '02 Keep Going in Week 2: Pick up your next steps in Week 2, so your build is ready for our next live session.',
      '03 Come to Office Hours: Get your questions answered live, so nothing slows your build down this week.',
      'Mark your calendar',
      'Week 2 Office Hours',
      'Thu, Dec 3, 12:00 to 1:00 PM MT / 1:00 to 2:00 PM CT',
      REPLAY_READY_COPY.officeHoursLine,
      `View the Session: ${APP}/sessions`,
      REPLAY_READY_COPY.closing,
      REPLAY_READY_COPY.from,
      'Sign In: https://learn.amplifiedimpact.io',
      `Questions? Write to ${SUPPORT_EMAIL}.`,
      'Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.',
    ]) {
      expect(text.split('\n'), line).toContain(line);
    }
  });
});

// D-297: the eyebrow read "Amplified AI Accelerator · Amplified AI Accelerator · December 2026 Cohort", because
// production stores the cohort as "Amplified AI Accelerator · December 2026" and the eyebrow says the program itself.
describe('the replay-ready email: the cohort is named once (D-297)', () => {
  const STORED = [
    'Amplified AI Accelerator · December 2026',
    'Amplified AI Accelerator · December 2026 Cohort',
    'Amplified AI Accelerator · Amplified AI Accelerator · December 2026',
    'AMPLIFIED AI ACCELERATOR · December 2026',
    'Amplified AI Accelerator - December 2026',
  ];

  it('is the same email, byte for byte, whether the stored name leads with the program or not', () => {
    for (const cohortName of STORED) {
      expect(replayReadyHtml(input({ cohortName })), cohortName).toBe(html);
      expect(replayReadyText(input({ cohortName })), cohortName).toBe(text);
    }
  });

  it('says the program once in the eyebrow, and not at all in the enrollment note', () => {
    for (const cohortName of STORED) {
      const lines = replayReadyText(input({ cohortName })).split('\n');
      expect(lines[2], cohortName).toBe('Amplified AI Accelerator · December 2026 Cohort');
      expect(lines.at(-1), cohortName).toBe('Amplified Impact, LLC. You’re getting this because you enrolled in the December 2026 Cohort.');
      const v = visible(replayReadyHtml(input({ cohortName })));
      expect(v.match(/Amplified AI Accelerator/gi), cohortName).toHaveLength(1);
      expect(v, cohortName).toContain('Amplified AI Accelerator · December 2026 Cohort');
    }
  });

  it('names another cohort the same way', () => {
    expect(replayReadyText(input({ cohortName: 'Amplified AI Accelerator · January 2027' })).split('\n')[2]).toBe('Amplified AI Accelerator · January 2027 Cohort');
    expect(replayReadyText(input({ cohortName: 'January 2027 Cohort' })).split('\n')[2]).toBe('Amplified AI Accelerator · January 2027 Cohort');
  });
});

// D-297: the intro and the letter's first paragraph were the same words every week. Connor's six pairs, word for word.
const INTROS = [
  'We just wrapped {title}, and the replay is ready for you. I’m excited for you to watch it, and even more excited to keep building with you this week.',
  '{title} is a wrap, and the replay is ready whenever you are. I loved building this one with you, and I can’t wait to see what you do with it this week.',
  'The replay from {title} is live and waiting for you. Grab a coffee, hit play, and let’s carry that momentum right into the rest of the week.',
  'Thank you for showing up and building with me on {title}. The replay is ready now, and I’m pumped to see how you put it to work this week.',
  '{title} is in the books, and your replay is up. Watch it while the ideas are fresh, and let’s keep this build moving together all week long.',
  'What a build we had on {title}, and the replay is ready for you now. I can’t wait to see your own version come together as you follow along this week.',
];
const LETTERS = [
  'What a session! Every time we build together, I watch this cohort get faster, sharper and more confident with AI, and this one was no exception. Watch the replay while it’s fresh, pause wherever you need to, and build right along with it.',
  'I always leave these live builds fired up, and this one was right up there with the best of them. Pull up the replay when you have a quiet block, pause as often as you like, and build your version step by step.',
  'Watching AI Implementers build in real time never gets old, and this session was full of great moments. Give the replay a watch while it’s fresh, then jump right into your own build with everything we covered.',
  'This is where the real progress happens, when we sit down and build side by side. If you missed anything or want a second look, the replay has every step ready for you to follow at your own pace.',
  'Your questions and energy made this session so much fun to lead, and I’m grateful for every one of you. Rewatch the parts that matter most to you, pause when you need a minute, and keep building right along with me.',
  'Every week I get more excited about what this cohort is creating with AI, and this session was a big one. Carve out some time for the replay soon, follow along on your own setup, and bring your questions to our next live session.',
];

/** A week's build, as the job sends it: its number is the week's and it carries no label. */
const build = (week: number, over: Partial<ReplayReadyInput> = {}): ReplayReadyInput => input({ n: week, week, ...over });
/** A week's office hour, as the job sends December's: `n` is 100 + the week and its label is "Week {n}". */
const officeHour = (week: number, over: Partial<ReplayReadyInput> = {}): ReplayReadyInput =>
  input({ n: 100 + week, week, label: `Week ${week}`, title: 'Office Hours', officeHours: null, ...over });

describe('the replay-ready email: the opening changes from one send to the next (D-297)', () => {
  it('has Connor’s six pairs, word for word, each intro with its own letter', () => {
    expect(REPLAY_READY_OPENINGS).toHaveLength(6);
    expect(REPLAY_READY_OPENINGS.map((o) => o.intro('{title}'))).toEqual(INTROS);
    expect(REPLAY_READY_OPENINGS.map((o) => o.letter)).toEqual(LETTERS);
    // No two alike.
    expect(new Set(INTROS).size).toBe(6);
    expect(new Set(LETTERS).size).toBe(6);
  });

  it('gives Week 1 the first pair, Week 2 the second, and comes round again at Week 7', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((w) => replayOpeningIndex(build(w)))).toEqual([0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5]);
    for (let w = 1; w <= 12; w++) {
      const i = (w - 1) % 6;
      const h = visible(replayReadyHtml(build(w)));
      const t = replayReadyText(build(w)).split('\n');
      expect(h, `week ${w}`).toContain(INTROS[i]!.replace('{title}', 'Speed to Lead'));
      expect(h, `week ${w}`).toContain(`Hi Dana, ${LETTERS[i]} Here are a few highlights`);
      // The plain text reads the same pair, and no other pair's words.
      expect(t[4], `week ${w}`).toBe(INTROS[i]!.replace('{title}', 'Speed to Lead'));
      expect(t[8], `week ${w}`).toBe(LETTERS[i]);
      for (let j = 0; j < 6; j++) {
        if (j === i) continue;
        expect(h, `week ${w}`).not.toContain(LETTERS[j]);
        expect(h, `week ${w}`).not.toContain(INTROS[j]!.replace('{title}', 'Speed to Lead'));
      }
    }
  });

  it('reads the week it is given, else the session’s number', () => {
    // A build whose number is not its week (a cohort laid out from a shape): the week picks.
    expect(replayOpeningIndex({ n: 9, week: 3 })).toBe(2);
    expect(replayOpeningIndex({ n: 4 })).toBe(3);
    // Week 0, and anything unreadable, still read one of the six.
    expect(replayOpeningIndex({ n: 0, week: 0 })).toBe(5);
    expect(replayOpeningIndex({ n: Number.NaN })).toBe(0);
    expect(replayOpeningIndex({ n: 2, week: 2, label: 'Session 2' })).toBe(1);
  });

  it('is stable: the same session reads the same words on every render, for every reader', () => {
    for (const make of [build, officeHour]) {
      for (let w = 1; w <= 8; w++) {
        const once = replayReadyHtml(make(w));
        expect(replayReadyHtml(make(w)), `week ${w}`).toBe(once);
        expect(replayReadyText(make(w)), `week ${w}`).toBe(replayReadyText(make(w)));
        const i = replayOpeningIndex(make(w));
        // Only the session picks: not the reader, the cohort, the highlights, the office hour ahead, the title or the link.
        for (const other of [
          make(w, { firstName: 'Lee' }),
          make(w, { firstName: '' }),
          make(w, { cohortName: 'Amplified AI Accelerator · January 2027' }),
          make(w, { highlights: [] }),
          make(w, { officeHours: { title: 'Office Hours', start: OH, mins: 60, today: true } }),
          make(w, { title: 'Another Title', employee: 'Marketing AI Employee', moduleId: 'marketing' }),
          make(w, { appUrl: 'https://example.test' }),
        ]) {
          expect(replayOpeningIndex(other), `week ${w}`).toBe(i);
          expect(replayReadyText(other), `week ${w}`).toContain(LETTERS[i]);
        }
      }
    }
  });

  it('never repeats on the next send: build, office hour, next week’s build, and so on', () => {
    // The order the emails go out in, for three times round the set.
    const sends: { name: string; i: number }[] = [];
    for (let w = 1; w <= 18; w++) {
      sends.push({ name: `week ${w} build`, i: replayOpeningIndex(build(w)) });
      sends.push({ name: `week ${w} office hour`, i: replayOpeningIndex(officeHour(w)) });
    }
    for (let k = 1; k < sends.length; k++) expect(sends[k]!.i, `${sends[k - 1]!.name} then ${sends[k]!.name}`).not.toBe(sends[k - 1]!.i);
    // Nor two sends apart: this week's build and next week's, this week's office hour and next week's.
    for (let k = 2; k < sends.length; k++) expect(sends[k]!.i, `${sends[k - 2]!.name} then ${sends[k]!.name}`).not.toBe(sends[k - 2]!.i);
    // A cohort with builds only, or office hours only, does not repeat week to week either.
    for (let w = 1; w < 18; w++) {
      expect(replayOpeningIndex(build(w + 1)), `builds, week ${w}`).not.toBe(replayOpeningIndex(build(w)));
      expect(replayOpeningIndex(officeHour(w + 1)), `office hours, week ${w}`).not.toBe(replayOpeningIndex(officeHour(w)));
    }
    // Every pair is read by a build within six weeks, and by an office hour too.
    expect(new Set([1, 2, 3, 4, 5, 6].map((w) => replayOpeningIndex(build(w)))).size).toBe(6);
    expect(new Set([1, 2, 3, 4, 5, 6].map((w) => replayOpeningIndex(officeHour(w)))).size).toBe(6);
  });

  it('tells a week’s office hour from its build by the label, whatever the session’s number', () => {
    // December numbers an office hour 100 + its week; a cohort laid out from a shape may number it as its build.
    for (let w = 1; w <= 8; w++) {
      expect(replayOpeningIndex({ n: 100 + w, week: w, label: `Week ${w}` })).toBe((w + 2) % 6);
      expect(replayOpeningIndex({ n: w, week: w, label: `Week ${w}` })).toBe((w + 2) % 6);
      expect(replayOpeningIndex({ n: w, week: w, label: `Week ${w}` })).not.toBe(replayOpeningIndex({ n: w, week: w }));
    }
  });

  it('changes nothing else: with the opening taken out, every week’s email is the same', () => {
    // One session number throughout, so the card and the preview line don't move; "Week {n}" is the list's own.
    const rest = (make: (o: Partial<ReplayReadyInput>) => string, week: number): string => {
      const o = REPLAY_READY_OPENINGS[replayOpeningIndex({ n: 2, week })]!;
      const out = make({ n: 2, week });
      expect(out).toContain(o.intro('Speed to Lead'));
      expect(out).toContain(o.letter);
      return out.replace(o.intro('Speed to Lead'), '{intro}').replace(o.letter, '{letter}').replace(/Week \d+/g, 'Week {n}');
    };
    const htmlOf = (o: Partial<ReplayReadyInput>): string => replayReadyHtml(input(o));
    const textOf = (o: Partial<ReplayReadyInput>): string => replayReadyText(input(o));
    for (let w = 2; w <= 6; w++) {
      expect(rest(htmlOf, w), `week ${w}`).toBe(rest(htmlOf, 1));
      expect(rest(textOf, w), `week ${w}`).toBe(rest(textOf, 1));
    }
    // And the first pair is the email as it was sent up to Dec 10, 2026 (D-276).
    expect(replayReadyText(build(1))).toContain(
      'We just wrapped Speed to Lead, and the replay is ready for you. I’m excited for you to watch it, and even more excited to keep building with you this week.',
    );
  });

  it('escapes the session’s title in every intro', () => {
    for (let w = 1; w <= 6; w++) {
      const h = replayReadyHtml(build(w, { title: 'Q&A <Live>' }));
      expect(h, `week ${w}`).toContain(REPLAY_READY_OPENINGS[w - 1]!.intro('Q&amp;A &lt;Live&gt;'));
      expect(h, `week ${w}`).not.toContain('<Live>');
    }
  });
});

// The copy lint, over every pair and over every week's whole email: Connor's house rules for these words.
describe('the replay-ready email: the copy lint over every opening (D-297)', () => {
  const words = REPLAY_READY_OPENINGS.flatMap((o, i) => [
    { name: `intro ${i + 1}`, text: o.intro('Speed to Lead') },
    { name: `letter ${i + 1}`, text: o.letter },
  ]);

  it('has no em or en dash, nor a hyphen standing in for one', () => {
    for (const { name, text: t } of words) {
      expect(t, name).not.toMatch(/[\u2012-\u2015]/);
      expect(t, name).not.toMatch(/&[mn]dash;/);
      expect(t, name).not.toMatch(/ - |--/);
    }
  });

  it('never says "operators" or "industry standard"', () => {
    for (const { name, text: t } of words) {
      expect(t, name).not.toMatch(/operators?/i);
      expect(t, name).not.toMatch(/industry[\s-]standard/i);
    }
  });

  it('keeps the curly apostrophes, with no straight quote or stray mark', () => {
    for (const { name, text: t } of words) {
      expect(t, name).not.toMatch(/['"`]/);
      expect(t, name).not.toMatch(/[{}<>]/);
      expect(t, name).not.toMatch(/\s{2,}|^\s|\s$/);
      expect(t, name).toMatch(/[.!]$/);
    }
    // The contractions Connor wrote are all there, curly.
    expect(words.map((x) => x.text).join(' ').match(/\w’\w/g)).toHaveLength(9);
  });

  it('names the session’s title once in each intro, and in no letter', () => {
    for (const o of REPLAY_READY_OPENINGS) {
      expect(o.intro('{title}').split('{title}')).toHaveLength(2);
      expect(o.letter).not.toContain('{title}');
      expect(o.intro('Speed to Lead')).not.toContain('{title}');
    }
  });

  it('holds over each week’s whole email, in both versions', () => {
    for (let w = 1; w <= 6; w++) {
      for (const out of [replayReadyHtml(build(w)), replayReadyText(build(w)), replayReadyHtml(officeHour(w)), replayReadyText(officeHour(w))]) {
        expect(out, `week ${w}`).not.toMatch(/[\u2012-\u2015]|&[mn]dash;/);
        expect(out, `week ${w}`).not.toMatch(/operators?|industry[\s-]standard/i);
        expect(out, `week ${w}`).not.toContain('{title}');
      }
    }
  });
});
