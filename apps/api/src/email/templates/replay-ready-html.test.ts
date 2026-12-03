// The replay-ready email in the learner emails' branded design (`replay-ready-html.ts`). Both outputs are snapshotted
// (with highlights and an office hour; and with neither), and the rules are asserted on their own: the exact copy, the
// branded parts and no confetti, the Watch Replay button to the AI Employee page and View the Session to /sessions,
// Session Highlights only when there are some (the letter's lead-in line too), the third list item and the dark box only
// with an office hour, "Today" for one on the send's day, every clock MT first and CT after it, escaping of everything
// staff typed, no em dash, no Zoom link, and the plain text saying what the HTML says.
import { describe, expect, it } from 'vitest';
import { SUPPORT_EMAIL } from '@ai/core/offer';
import { SKILL_EMAIL_LOGO_URL, WEEK0_CONFETTI_URL } from './branded-html';
import { REPLAY_READY_COPY, replayReadyHtml, replayReadyText } from './replay-ready-html';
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
      'We just wrapped Speed to Lead, and the replay is ready for you. I’m excited for you to watch it, and even more excited to keep building with you this week.',
    );
  });

  it('opens the letter with the reader’s name, a warm paragraph, and the highlights’ lead-in', () => {
    const v = visible(html);
    expect(v).toContain(`Hi Dana, ${REPLAY_READY_COPY.letter} Here are a few highlights from the session to bring back the big moments.`);
    // Two or three sentences, in the welcome's voice.
    expect(REPLAY_READY_COPY.letter.split(/(?<=[.!?])\s+/)).toHaveLength(3);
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
    expect(visible(replayReadyHtml(anon))).toContain(`Hi, ${REPLAY_READY_COPY.letter}`);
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
    expect(text.split('\n').slice(0, 5)).toEqual(['Dana, The Replay Is Ready', '', 'Amplified AI Accelerator · December 2026 Cohort', '', REPLAY_READY_COPY.intro('Speed to Lead')]);
    for (const line of [
      'Hi Dana,',
      REPLAY_READY_COPY.letter,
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
