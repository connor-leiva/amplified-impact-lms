import type * as Skills from '@ai/core/skills';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { CONSENT, SENDERS } from '../legal/content';
import { GUIDE_SENDERS, GUIDES, inSkillLibrary, isGuided, type Guide } from './content';
import { esc, guideFor, renderGuideBody, renderGuideHead, renderSetup } from './render';
import { exportGuide } from './setup-export';
import { GUIDE_HTML } from './vite-plugin';
import { TASK_SYNC_MORNING_ADD_ON, TASK_SYNC_PROMPT } from './task-sync-starter';

// The free guides' markup contract (D-038, D-039, D-045), on the parsed DOM, for every guide. What the
// script does with it is `main.test.ts`'s; that the API serves it is
// `apps/api/test/guides.test.ts`'s.
//
// Values a visitor sees or a link depends on are typed out here, not read from the content files, so
// a change to one is a change to this file too.
//
// The Reel Editor is a skill, so its page is a guided page (D-151): its setup is in learn, behind
// sign-in, and its page shows the steps' titles (`gated.test.ts`, `skill-library.test.ts`). Its words
// stay in `reel-editor.ts`, drawn here as the day `FREE_SKILLS` names it would, free, through
// `renderSetup()`, the renderer that carries them, so they are still held word for word. The page
// contract below is the two PDF guides'.
vi.mock('@ai/core/skills', async (importOriginal) => {
  const real = await importOriginal<typeof Skills>();
  return { ...real, isFreeSkill: (id: string) => id === 'reel-editor' || real.isFreeSkill(id) };
});

const parse = (guide: Guide) =>
  new DOMParser().parseFromString(
    `<!doctype html><html lang="en"><head>${renderGuideHead(guide)}</head><body>${renderGuideBody(guide)}</body></html>`,
    'text/html',
  );
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(resolve(HERE, path), 'utf8');

/** What differs between the guides, typed out. */
const EXPECTED = {
  'task-sync-starter': {
    title: 'Task Sync Starter Kit · Amplified Impact',
    h1: 'Task Sync Starter Kit',
    anchor: 'get-the-kit',
    button: 'Get the Kit',
    file: '/downloads/task-sync-starter-kit.pdf',
    filename: 'Task Sync Starter Kit - Amplified Impact.pdf',
    magic: '%PDF-',
    minBytes: 100_000,
    unlockKey: 'tss-unlocked',
  },
  'ops-time-audit': {
    title: 'The Ops Time Audit · Amplified Impact',
    h1: 'The Ops Time Audit',
    anchor: 'get-the-guide',
    button: 'Get the Guide',
    file: '/downloads/ops-time-audit.pdf',
    filename: 'The Ops Time Audit - Amplified Impact.pdf',
    magic: '%PDF-',
    minBytes: 100_000,
    unlockKey: 'ota-unlocked',
  },
} as const;

// "Nothing scrolls sideways" at 320px (Spring's plan). An eyebrow keeps its audience together with
// no-break spaces, so its longest unbreakable run has to fit the hero at the narrowest phone: 280px of
// text (320 less 20px on each side) at 12px mono, uppercase, 0.08em tracking. Measured in Chromium at
// 8.2px a character ("For Buyer’s Agents and Listing Agents", 37 characters, was 302px and scrolled
// /appointment-follow-up sideways by 2px), so 34 characters is the most that fits.
describe('every skill page’s eyebrow fits a 320px phone', () => {
  it('has no unbreakable run longer than 34 characters', () => {
    const tooLong = Object.entries(GUIDES)
      .map(([slug, g]) => [slug, g.hero.eyebrow, Math.max(...g.hero.eyebrow.split(/[ ·]+/).map((run) => run.length))] as const)
      .filter(([, , longest]) => longest > 34);
    expect(tooLong).toEqual([]);
  });
});

describe('the list of guides', () => {
  it('has every guide, each with a shell the build reads and the API serves by the same slug', () => {
    expect(Object.keys(GUIDES)).toEqual([
      'task-sync-starter',
      'ops-time-audit',
      'reel-editor',
      'database-health-check',
      'recruiting-prep',
      'team-playbook-builder',
      'content-strategist',
      'perfect-week',
      'inbox-meeting-follow-through',
      'due-diligence-review',
      'repair-request-response',
      'counter-explainer',
      'offer-strategy',
      'offer-comparison',
      'pricing-conversation-prep',
      'appointment-follow-up',
      'showing-tour-prep',
      'low-appraisal-response',
      'team-pnl-review',
      'new-construction-review',
      'listing-description-writer',
      'market-update-email',
      'l10-meeting-prep',
      'open-house-follow-up',
      'sphere-touch-plan',
      'fub-pipeline-review',
      'speed-to-lead-reply',
      'fub-automation-audit',
      'seller-listing-update',
      'listing-appointment-prep',
      'expired-fsbo-outreach',
      'agent-1on1-prep',
      'tc-file-audit',
      'post-closing-client-care',
      'team-ai-brain',
      'ai-brain-tuneup',
      'ai-brain-setup',
      'new-agent-onboarding-plan',
      'card-bank-feed-audit',
      'commission-tie-out',
      'team-payout-journals',
      'month-end-close',
      'trust-earnest-watch',
      'vendor-1099-readiness',
      'quarterly-tax-profit-first',
      'lead-source-roi',
      'contract-to-close-deadlines',
      'new-contract-intake',
      'missing-documents-audit',
      'weekly-status-updates',
      'stalled-item-follow-up',
      'closing-week-checklist',
      'listing-to-live',
      'post-close-file-closeout',
      'morning-brief',
    ]);
    expect(GUIDE_HTML).toEqual(Object.keys(GUIDES).map((slug) => `${slug}.html`));
    for (const slug of Object.keys(GUIDES)) {
      expect(GUIDES[slug]!.slug).toBe(slug);
      const shell = read(`../../${slug}.html`);
      expect(shell, slug).toContain('<!--guide:head-->');
      expect(shell, slug).toContain('<!--guide:body-->');
      // A skill page's shell loads skills.css, the guide styles plus its own (D-052).
      expect(shell, slug).toMatch(/href="\/src\/guides\/(guides|skills)\.css"/);
      expect(shell, slug).toContain('src="/src/guides/main.ts"');
    }
  });

  it('keeps every guide apart: its own anchor, PDF and unlock key', () => {
    const guides = Object.values(GUIDES);
    for (const pick of [(g: Guide) => g.download.href, (g: Guide) => g.unlockKey, (g: Guide) => g.download.filename]) {
      expect(new Set(guides.map(pick)).size).toBe(guides.length);
    }
  });

  it('names a slug nobody wrote as a build error', () => {
    expect(() => guideFor('nope')).toThrow(/No guide has the slug "nope"/);
  });

  it('gives every guide a self-referencing canonical on www', () => {
    for (const guide of Object.values(GUIDES)) {
      const page = parse(guide);
      expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href'), guide.slug).toBe(
        `https://www.amplifiedimpact.io/${guide.slug}`,
      );
    }
  });
});

describe.each(Object.keys(EXPECTED) as Array<keyof typeof EXPECTED>)('/%s', (slug) => {
  const want = EXPECTED[slug];
  const guide = guideFor(slug);
  const doc = parse(guide);
  const $ = (selector: string) => doc.querySelector(selector);
  const $$ = (selector: string) => Array.from(doc.querySelectorAll(selector));

  it('names the page and its canonical address', () => {
    expect(text($('title'))).toBe(want.title);
    expect($('meta[property="og:url"]')?.getAttribute('content')).toBe(`https://www.amplifiedimpact.io/${slug}`);
    expect($('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://www.amplifiedimpact.io/${slug}`);
    expect($$('h1').map(text)).toEqual([want.h1]);
  });

  it("posts the opt-in to the guide's own route, as a plain form that works with no script", () => {
    const form = $('#guide-form') as HTMLFormElement;
    expect(form.getAttribute('method')).toBe('post');
    expect(form.getAttribute('action')).toBe(`/api/${slug}`);
    expect(form.hasAttribute('novalidate')).toBe(false);
    expect($$('#guide-form input').map((i) => (i as HTMLInputElement).name)).toEqual(['firstName', 'email', 'website']);
  });

  it('asks for a first name and an email, both required', () => {
    const name = $('#guide-firstName') as HTMLInputElement;
    const email = $('#guide-email') as HTMLInputElement;
    expect([name.name, name.type, name.required, name.autocomplete]).toEqual(['firstName', 'text', true, 'given-name']);
    expect([email.name, email.type, email.required, email.autocomplete]).toEqual(['email', 'email', true, 'email']);
    expect(text($('label[for="guide-firstName"]'))).toBe('First name');
    expect(text($('label[for="guide-email"]'))).toBe('Email');
  });

  it('has no phone field and no SMS box: the API refuses to record either from a guide (D-038)', () => {
    expect($$('input[name="phone"], input[name="smsConsent"], input[type="tel"], input[type="checkbox"]')).toEqual([]);
  });

  it('hides the honeypot from people and from the tab order', () => {
    const trap = $('#guide-website') as HTMLInputElement;
    expect(trap.name).toBe('website');
    expect(trap.tabIndex).toBe(-1);
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('says, under the button, exactly what CONSENT.guides records, naming only Amplified Impact, LLC (D-041)', () => {
    expect(text($('#guide-form .legal'))).toBe(
      'By signing up, you agree to our Terms of Service and Privacy Policy and to emails from Amplified Impact, LLC. Unsubscribe anytime.',
    );
    expect(text($('#guide-form .legal'))).toBe(CONSENT.guides);
    const links = $$('#guide-form .legal a').map((a) => [text(a), a.getAttribute('href'), a.getAttribute('target')]);
    expect(links).toEqual([
      ['Terms of Service', '/terms', '_blank'],
      ['Privacy Policy', '/privacy', '_blank'],
    ]);
  });

  it('never mentions Spring or Spring B anywhere on the page (D-039)', () => {
    expect(doc.documentElement.outerHTML).not.toMatch(/Spring/);
  });

  it('has the button the reel promises, and an error line that is an alert', () => {
    expect(text($('#guide-form button[type="submit"]'))).toBe(want.button);
    expect($('#guide-error')?.getAttribute('role')).toBe('alert');
  });

  it('keeps the download in the same card as the form, behind it, under its own unlock key', () => {
    const card = $(`#${want.anchor}`)!;
    expect(card.getAttribute('data-unlock-key')).toBe(want.unlockKey);
    const download = $('#download')!;
    expect(download.closest(`#${want.anchor}`)).toBe(card);
    expect(download.classList.contains('unlocked')).toBe(true);
    expect(download.getAttribute('tabindex')).toBe('-1');
    expect($('#guide-form')!.closest('.locked')?.closest(`#${want.anchor}`)).toBe(card);
  });

  it('offers one "Download Here", saved under the guide\'s own name, from a file the build ships', () => {
    expect($$('[data-download]')).toHaveLength(1);
    const link = $('#download a[data-download]')!;
    expect(text(link)).toBe('Download Here');
    expect(link.getAttribute('href')).toBe(want.file);
    expect(link.getAttribute('download')).toBe(want.filename);
    const file = readFileSync(resolve(HERE, `../../public${want.file}`));
    expect(file.subarray(0, want.magic.length).toString('latin1')).toBe(want.magic);
    expect(file.length).toBeGreaterThan(want.minBytes);
  });

  it('has the in-app browser hint, hidden until the script finds one', () => {
    const hint = $('#download [data-in-app]') as HTMLElement;
    expect(hint.hidden).toBe(true);
    expect(text(hint)).toMatch(/Open in browser/);
  });

  it('sends the lower button back up to the opt-in', () => {
    // Outside the opt-in card: inside it, a skill's setup steps have outline buttons of their own. In the
    // library's look (D-072) it is the "What you need" band's button.
    const lower = $$('main > section:not(.optin) a.btn-outline, main > .sk-band a.sk-cta');
    expect(lower.map((a) => [text(a), a.getAttribute('href')])).toEqual([
      [want.button, `#${want.anchor}`],
    ]);
  });

  it('names every section by its own heading, with no id used twice', () => {
    for (const section of $$('section[aria-labelledby]')) {
      expect(doc.getElementById(section.getAttribute('aria-labelledby')!), section.className).not.toBeNull();
    }
    const ids = $$('[id]').map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('links the Terms, the Privacy Policy and the Accessibility Statement from the footer too', () => {
    expect($$('footer a').map((a) => a.getAttribute('href'))).toEqual(['/terms', '/privacy', '/accessibility']);
  });

  it('follows the house rule: no em dashes anywhere in the copy', () => {
    expect(doc.body.textContent).not.toContain('—');
    expect(JSON.stringify(guide)).not.toContain('—');
  });
});

describe('The Ops Time Audit, its own parts (D-039)', () => {
  const doc = parse(guideFor('ops-time-audit'));
  const $$ = (selector: string) => Array.from(doc.querySelectorAll(selector));

  it("shows page 2's example report as a real table, with its headers and five rows", () => {
    expect($$('.report-table thead th').map(text)).toEqual(['Category', 'Est. hrs/wk', 'Evidence', 'Tag', 'AI-ready']);
    const rows = $$('.report-table tbody tr').map((tr) => [
      text(tr.querySelector('th[scope="row"]')),
      text(tr.querySelector('.hrs')),
      text(tr.querySelector('.tag')),
      text(tr.querySelector('.ready')),
    ]);
    expect(rows).toEqual([
      ['Follow-up writing', '6.5 hrs/wk', 'Draft', 'AI-ready: Yes'],
      ['Transaction coordination', '4 hrs/wk', 'Draft', 'AI-ready: Partial'],
      ['Meeting notes and action items', '3 hrs/wk', 'Run', 'AI-ready: Yes'],
      ['Lead routing and assignment', '2.5 hrs/wk', 'Run', 'AI-ready: Partial'],
      ['Reporting and scorecard assembly', '2 hrs/wk', 'Run', 'AI-ready: Yes'],
    ]);
    expect(text(doc.querySelector('.verdict'))).toMatch(/^Build this first: Follow-up writing\. It has more hours/);
  });

  it('names the three doors with the plan each needs', () => {
    const doors = $$('.tile-label').map((label) => {
      const li = label.closest('li')!;
      return [text(label), text(li.querySelector('strong')), text(li.querySelector('.tile-tag'))];
    });
    expect(doors).toEqual([
      ['Door A', 'Connected tools', 'Paid Claude plans'],
      ['Door B', 'Files or screenshots', 'Any Claude plan'],
      ['Door C', 'Interview', 'Any Claude plan'],
    ]);
  });

  it('points to the Task Sync Starter Kit in the same tab, as page 8 does', () => {
    const link = doc.querySelector('.crosslink a')!;
    expect(text(link)).toBe('The Task Sync Starter Kit');
    expect(link.getAttribute('href')).toBe('/task-sync-starter');
    expect(link.hasAttribute('target')).toBe(false);
  });
});

/**
 * The entries of a ZIP, read from its central directory, and each one's contents. Enough of the format
 * for a test: no ZIP64, no encryption, stored or deflated.
 */
function unzip(buf: Buffer): Map<string, Buffer> {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('No end of central directory: not a ZIP.');
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const skip = nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const local = buf.readUInt32LE(at + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out.set(name, method === 8 ? inflateRawSync(raw) : raw);
    at += 46 + skip;
  }
  return out;
}

describe('The Reel Editor, its own parts (D-045)', () => {
  const guide = guideFor('reel-editor');
  const doc = parse(guide);
  const $ = (selector: string) => doc.querySelector(selector);
  const $$ = (selector: string) => Array.from(doc.querySelectorAll(selector));
  // Its setup, as its content carries it (D-151: in learn, not on its page).
  const setup = new DOMParser().parseFromString(`<!doctype html><body><div id="download">${renderSetup(guide)}</div></body>`, 'text/html');
  const s$ = (selector: string) => setup.querySelector(selector);
  const s$$ = (selector: string) => Array.from(setup.querySelectorAll(selector));
  const steps = () => s$$('#download .setup > li');

  it('walks through setup in the unlocked card, numbered, with the download as step 2', () => {
    expect(steps().map((li) => [text(li.querySelector('.setup-n')), text(li.querySelector('h3'))])).toEqual([
      ['1', 'Turn On Code Execution'],
      ['2', 'Download the Skill'],
      ['3', 'Add It to Claude'],
      ['4', 'Make Your First Reel'],
    ]);
    // The number is drawn, and the list already says it.
    expect(steps().every((li) => li.querySelector('.setup-n')?.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(steps()[1]!.querySelector('a[data-download]')).not.toBeNull();
    expect(steps()[1]!.querySelector('[data-in-app]')).not.toBeNull();
    expect(text(steps()[1])).toContain('Don’t unzip it.');
  });

  it("opens Claude's own settings and skills pages in a new tab, from steps 1 and 3", () => {
    const links = s$$('#download .setup a:not([data-download]):not([data-copy-open])').map((a) => [
      text(a),
      a.getAttribute('href'),
      a.getAttribute('target'),
      a.getAttribute('rel'),
    ]);
    expect(links).toEqual([
      ['Open Claude Settings', 'https://claude.ai/settings/capabilities', '_blank', 'noopener'],
      ['Open Claude Skills', 'https://claude.ai/customize/skills', '_blank', 'noopener'],
    ]);
  });

  it('copies the first Reel prompt and opens a new Claude chat from its step, in a new tab (D-070)', () => {
    const open = s$$('#download .setup a[data-copy-open]');
    expect(open.map((a) => [text(a), a.getAttribute('href'), a.getAttribute('target')])).toEqual([
      ['Copy & Open Claude', 'https://claude.ai/new', '_blank'],
    ]);
    expect(open[0]?.closest('.setup-step')?.querySelector('[data-copy-text]')).not.toBeNull();
  });

  it('walks the setup one step at a time once the script runs, with Back and Next in the markup (D-070)', () => {
    const box = s$('#download [data-guided]');
    expect(box?.getAttribute('data-guided-key')).toBe('re-unlocked-step-claude');
    expect(steps().map((li) => li.getAttribute('data-step'))).toEqual(['1', '2', '3', '4']);
    expect(box?.querySelector('[data-guided-progress]')?.getAttribute('data-guided-progress')).toBe('Step {n} of {total}');
    expect(s$$('#download [data-guided-nav] button').map(text)).toEqual(['Back', 'Next', 'Start Over']);
    // Hidden until the script turns the list into steps: with no script, every step shows.
    expect(box?.querySelector('[data-guided-nav]')?.hasAttribute('hidden')).toBe(true);
  });

  it('says, in Instagram, to open the real browser, about a ZIP rather than a PDF', () => {
    const hint = text(s$('#download [data-in-app]'));
    expect(hint).toMatch(/Open in browser/);
    expect(hint).not.toMatch(/PDF/);
  });

  it('ships the skill as Claude takes it: one reel-editor folder whose SKILL.md is named reel-editor', () => {
    // Claude's upload refuses a ZIP whose folder name and skill name differ, or that has no SKILL.md.
    const zip = unzip(readFileSync(resolve(HERE, '../../public/downloads/reel-editor.zip')));
    const names = [...zip.keys()];
    expect(names.every((n) => n.startsWith('reel-editor/'))).toBe(true);
    expect(names.some((n) => n.includes('__MACOSX') || n.endsWith('.DS_Store'))).toBe(false);
    const skill = zip.get('reel-editor/SKILL.md')?.toString('utf8') ?? '';
    expect(skill.match(/^---\nname: (.+)\n/)?.[1]).toBe('reel-editor');
    expect(names).toContain('reel-editor/scripts/setup.sh');
  });

  it("keeps its phone-to-computer words, whose link now leads on to its guide in learn (D-151)", () => {
    const h = guide.download.handoff!;
    expect(h.label).toBe('Send This to My Computer');
    expect(h.href.startsWith('mailto:?')).toBe(true);
    const params = new URLSearchParams(h.href.slice('mailto:?'.length));
    expect(params.get('subject')).toBe('Reel Editor: add it to Claude on your computer');
    // `#download` is where the setup was: the page's script sends it on to the guide in learn.
    expect(params.get('body')).toBe('Open this on your computer:\nhttps://www.amplifiedimpact.io/reel-editor#download');
    expect(h.share).toEqual({ title: 'Reel Editor: add it to Claude on your computer', url: 'https://www.amplifiedimpact.io/reel-editor#download' });
    // The page itself draws no hand-off: there is nothing to set up on it.
    expect($('.handoff')).toBeNull();
  });

  it('copies "Edit this into a Reel" from step 4, by a button named for what it does', () => {
    const chip = steps()[3]!.querySelector('button[data-copy]')!;
    expect(chip.getAttribute('type')).toBe('button');
    expect(text(chip.querySelector('[data-copy-text]'))).toBe('Edit this into a Reel');
    expect(text(chip.querySelector('.visually-hidden'))).toBe('Copy:');
    expect(chip.querySelector('.chip-tag')?.getAttribute('aria-hidden')).toBe('true');
    expect(chip.getAttribute('data-toast')).toBe('Copied. Paste it into Claude.');
  });

  it("lists what to say, in the README's three groups, in its guided setup (D-151), not on its page", () => {
    expect($('section.prompts')).toBeNull();
    const [prompts] = exportGuide(guide).prompts;
    expect(prompts?.heading).toBe('What to say');
    expect(prompts?.groups.map((g) => g.label)).toEqual([
      'To start',
      'Quick fixes, no full re-render',
      'Other changes',
    ]);
    expect(prompts?.groups.flatMap((g) => g.items)).toEqual([
      'Edit this into a Reel',
      'Make this more engaging with animations, sound effects and music',
      'Make my voice louder',
      'Turn the sound effects down',
      'No music',
      'Move the graphics lower',
      'Make it look more like a creator edited it',
      'Cleaner, less busy',
    ]);
  });

  it('copies nothing on its page, so needs no live region for it (D-151)', () => {
    expect($$('[aria-live], [data-copy]')).toEqual([]);
  });

  it('answers its questions in <details>, which open with no script', () => {
    const items = $$('section.faq details.faq-item');
    expect(items.map((d) => text(d.querySelector('summary')))).toEqual([
      'Does it work on Claude’s free plan?',
      'Claude stopped partway through.',
      'How long does it take?',
      'My video won’t upload.',
      'My Mac unzipped the download.',
      'The skill is greyed out, or setup fails.',
      'Can it match a style I like?',
      'Is the music safe to post?',
      'Does it work for TikTok and Shorts?',
      'Do I need editing software?',
    ]);
    expect(items.every((d) => text(d.querySelector('p')).length > 0)).toBe(true);
  });

  it("asks for a paid plan, as the skill's README does", () => {
    const section = $$('section.sk-band-cards').find((s) => text(s.querySelector('h2')) === 'What you need')!;
    const need = Array.from(section.querySelectorAll('li')).map((li) => [
      text(li.querySelector('strong')),
      text(li.querySelector('.sk-body')),
    ]);
    expect(need[0]).toEqual(['A paid Claude plan', 'Pro, Max, Team or Enterprise.']);
  });

  it('lays its four-card and two-card rows out two by two, each card with its small label', () => {
    expect($$('ul.sk-cards-2').map((ul) => ul.children.length)).toEqual([4, 2]);
    expect($$('ul.sk-cards-2 .sk-label').map(text)).toEqual([
      'You compare two things',
      'You walk through a process',
      'You list the rules',
      'You say a number',
      'Editorial',
      'Creator',
    ]);
    // Who does what is only Run, Draft and Own: these labels are cards, never that band.
    expect($$('.sk-roles')).toHaveLength(0);
  });

  it('ends on the questions, after the tips for the best results; "What to say" is in its guided setup (D-151)', () => {
    expect($$('main > .sk-band h2').map(text)).toEqual([
      'What you get back',
      'Graphics that explain, not decorate',
      'Two looks',
      'What you need',
      'For the best results',
      'Good to know',
    ]);
    expect($('.sk-pair')).toBeNull();
  });
});

/** An MP4's top-level boxes, in order: enough to see the codec and where the index sits. */
function mp4Boxes(buf: Buffer): string[] {
  const boxes: string[] = [];
  for (let at = 0; at + 8 <= buf.length;) {
    const size = buf.readUInt32BE(at);
    boxes.push(buf.subarray(at + 4, at + 8).toString('latin1'));
    if (size < 8) break;
    at += size;
  }
  return boxes;
}

describe("The Reel Editor's before and after (D-045)", () => {
  const doc = parse(guideFor('reel-editor'));
  const figures = Array.from(doc.querySelectorAll('section.compare figure.clip'));

  it('sits beside the opt-in, in the hero: the raw take beside the Reel the skill made of it (D-072)', () => {
    const hero = doc.querySelector('main .sk-hero');
    expect([...(hero?.children ?? [])].map((el) => el.className)).toEqual(['sk-intro', 'card optin', 'compare sk-show sk-compare']);
    const compare = hero?.querySelector('section.compare');
    expect(compare?.getAttribute('aria-labelledby')).toBe(compare?.querySelector('h2')?.id);
    expect(text(compare?.querySelector('h2'))).toBe('One take, before and after');
    expect(doc.querySelectorAll('section.compare')).toHaveLength(1);
    expect(figures.map((f) => text(f.querySelector('.clip-label')))).toEqual(['Before · 2:45', 'After · 1:05']);
  });

  it.each([
    ['/media/reel-editor-before.mp4', '/media/reel-editor-before.jpg'],
    ['/media/reel-editor-after.mp4', '/media/reel-editor-after.jpg'],
  ])('ships %s as H.264 with its index first, and its poster as a JPEG', (src, poster) => {
    const video = figures.find((f) => f.querySelector('source')?.getAttribute('src') === src)?.querySelector('video');
    expect(video?.getAttribute('poster')).toBe(poster);
    const mp4 = readFileSync(resolve(HERE, `../../public${src}`));
    // H.264 ('avc1'), never HEVC, which Firefox and many Android phones cannot play.
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('hvc1')) || mp4.includes(Buffer.from('hev1'))).toBe(false);
    // `moov` before `mdat` ("faststart"): it plays before it has all downloaded.
    const boxes = mp4Boxes(mp4);
    expect(boxes.indexOf('moov')).toBeGreaterThanOrEqual(0);
    expect(boxes.indexOf('moov')).toBeLessThan(boxes.indexOf('mdat'));
    // Small enough to stream on a phone, and to keep in the repository.
    expect(mp4.length).toBeLessThan(15_000_000);
    const jpg = readFileSync(resolve(HERE, `../../public${poster}`));
    expect([jpg[0], jpg[1]]).toEqual([0xff, 0xd8]);
    expect(jpg.length).toBeLessThan(150_000);
  });
});

describe('the before-and-after section (D-045)', () => {
  // The markup contract, on a guide made up for it.
  const clip = (label: string, length: string) => ({
    label,
    length,
    caption: `${label} caption.`,
    src: `/media/${label.toLowerCase()}.mp4`,
    poster: `/media/${label.toLowerCase()}.jpg`,
    width: 720,
    height: 1280,
  });
  const doc = parse({
    ...guideFor('reel-editor'),
    sections: [
      {
        kind: 'compare',
        eyebrow: 'Real Example',
        heading: 'One clip, before and after',
        body: 'Straight off the camera, then edited.',
        clips: [clip('Before', '1:40'), clip('After', '1:05')],
      },
    ],
  });
  const figures = Array.from(doc.querySelectorAll('section.compare figure.clip'));

  it('shows each clip as a captioned figure, in order, under its own heading', () => {
    expect(text(doc.querySelector('section.compare h2'))).toBe('One clip, before and after');
    expect(figures.map((f) => text(f.querySelector('figcaption')))).toEqual([
      'Before · 1:40 Before caption.',
      'After · 1:05 After caption.',
    ]);
  });

  it('plays inline with controls, and fetches nothing but the poster until played', () => {
    for (const f of figures) {
      const video = f.querySelector('video')!;
      expect(video.hasAttribute('controls')).toBe(true);
      expect(video.hasAttribute('playsinline')).toBe(true);
      expect(video.getAttribute('preload')).toBe('none');
      expect(video.hasAttribute('autoplay')).toBe(false);
      expect([video.getAttribute('width'), video.getAttribute('height')]).toEqual(['720', '1280']);
      expect(video.getAttribute('poster')).toMatch(/^\/media\/.+\.jpg$/);
      const source = video.querySelector('source')!;
      expect(source.getAttribute('type')).toBe('video/mp4');
      expect(source.getAttribute('src')).toMatch(/^\/media\/.+\.mp4$/);
    }
  });
});

describe('a PDF guide, untouched by the skill parts (D-045)', () => {
  it.each(['ops-time-audit'])('/%s has no setup, handoff, copy buttons or live region', (slug) => {
    const doc = parse(guideFor(slug));
    expect(doc.querySelectorAll('.setup, .handoff, [data-copy], [aria-live], details').length).toBe(0);
  });
});

describe('the Task Sync Starter Kit, walked one step at a time (D-070)', () => {
  const doc = parse(guideFor('task-sync-starter'));
  const steps = () => [...doc.querySelectorAll('#download .setup-step')];

  it('follows the kit: download, training off, the prompt, a test run, tools, then the morning run', () => {
    expect(steps().map((li) => text(li.querySelector('h3')))).toEqual([
      'Download the Kit',
      'Turn Off Training First',
      'Copy the Task Sync Prompt',
      'Test It on Last Week’s Meeting',
      'Connect Your Tools',
      'Run It Every Weekday Morning',
    ]);
    expect(steps()[0]?.querySelector('a[data-download]')?.getAttribute('href')).toBe('/downloads/task-sync-starter-kit.pdf');
  });

  it('copies the kit’s prompt and morning add-on exactly as written, each with Copy & Open Claude', () => {
    const blocks = [...doc.querySelectorAll('#download .chip-block [data-copy-text]')].map((el) => el.textContent);
    expect(blocks).toEqual([TASK_SYNC_PROMPT, TASK_SYNC_MORNING_ADD_ON]);
    expect(TASK_SYNC_PROMPT.startsWith('You are the follow-up coordinator for my real estate team.')).toBe(true);
    expect(TASK_SYNC_PROMPT).toContain('BEFORE YOU CREATE ANYTHING');
    expect(TASK_SYNC_PROMPT.endsWith('or give me a checklist I can paste.')).toBe(true);
    const opens = [...doc.querySelectorAll('#download a[data-copy-open]')];
    expect(opens.map((a) => [text(a), a.getAttribute('href')])).toEqual([
      ['Copy & Open Claude', 'https://claude.ai/new'],
      ['Copy & Open Claude', 'https://claude.ai/new'],
    ]);
  });

  it('has the toast for its copy buttons, and its place remembered under its own key', () => {
    expect(doc.getElementById('guide-live')?.getAttribute('aria-live')).toBe('polite');
    expect(doc.querySelector('[data-guided]')?.getAttribute('data-guided-key')).toBe('tss-unlocked-step-claude');
  });
});

describe('who a guide sign-up hears from (D-041)', () => {
  it('is Amplified Impact, LLC, the same on the guide pages and in the legal pages', () => {
    expect(GUIDE_SENDERS).toBe('Amplified Impact, LLC');
    expect(SENDERS).toBe(GUIDE_SENDERS);
  });
});

describe('the layouts (D-071)', () => {
  it('draws every free skill, the Reel Editor and the Task Sync kit in the library’s look, and The Ops Time Audit in its own', () => {
    const looks = Object.values(GUIDES).filter((g) => g.layout === 'skill');
    expect(looks.map((g) => g.slug).sort()).toEqual(Object.keys(GUIDES).filter((slug) => slug !== 'ops-time-audit').sort());
    for (const g of looks) {
      const doc = parse(g);
      expect(doc.querySelector('header.sk-top nav[aria-label="Breadcrumb"] a[href="/library"]'), g.slug).not.toBeNull();
      expect(doc.querySelectorAll('.eyebrow'), g.slug).toHaveLength(1);
      expect(doc.querySelectorAll('.sk-hero > .sk-intro, .sk-hero > .optin'), g.slug).toHaveLength(2);
      // The hero's picture: a skill's sample, the Reel Editor's before and after, the kit's example.
      expect(doc.querySelector('.sk-hero > section.sample, .sk-hero > section.sk-show'), g.slug).not.toBeNull();
      // A paid skill (D-082) has the Skill Library card where a free one has its sign-up. A skill's
      // page shows its setup's titles (D-151); the Task Sync kit, not a skill, its whole setup.
      if (inSkillLibrary(g)) expect(doc.querySelector('#skill-library'), g.slug).not.toBeNull();
      if (isGuided(g)) expect(doc.querySelector('[data-guide-preview] .guided-head'), g.slug).not.toBeNull();
      else expect(doc.querySelector('[data-guided] .guided-head'), g.slug).not.toBeNull();
    }
    for (const g of looks.filter((x) => x.grok === undefined && x.sections.some((s) => s.kind === 'sample'))) {
      // Every skill's sample has a "Bottom line" (or "Bottom line for the agent"), drawn as its callout.
      // A Grok Bot template's sample is the template's own (D-100), held to it in grok-templates.test.ts.
      expect(text(parse(g).querySelector('.sk-hero .sample-bottom h3')), g.slug).toMatch(/^Bottom line/i);
    }
    const ota = parse(guideFor('ops-time-audit'));
    expect(ota.querySelector('header.hero')).not.toBeNull();
    expect(ota.querySelector('main.page')).not.toBeNull();
    expect(ota.querySelector('[class^="sk"]:not(.skip), [class*=" sk-"], [data-sk-bar], .guided-head')).toBeNull();
  });

  it('sets the Task Sync kit’s example beside the opt-in as a sheet, the task in green, and names its own bar (D-072)', () => {
    const doc = parse(guideFor('task-sync-starter'));
    const example = doc.querySelector('.sk-hero > section.example.sk-show');
    expect(example?.getAttribute('aria-labelledby')).toBe(example?.querySelector('h2')?.id);
    expect(text(example?.querySelector('h2'))).toBe('One sentence from a team meeting, turned into a task');
    expect(text(example?.querySelector('blockquote'))).toBe(
      'Maria, can you get the Hendersons’ inspection response drafted before their deadline Thursday?',
    );
    expect(text(example?.querySelector('.sk-task .task-title'))).toBe('Draft the Hendersons’ inspection response');
    expect([...(example?.querySelectorAll('.sk-task dt') ?? [])].map(text)).toEqual(['Owner', 'Due', 'Priority', 'Subtasks', 'Source']);
    expect([...doc.querySelectorAll('.sk-facts li')].map(text)).toEqual(['Free', 'About 20 minutes to set up', 'Works in Claude']);
    expect(text(doc.querySelector('[data-sk-bar] a'))).toBe('Get the Free Kit');
    expect(doc.querySelector('[data-sk-bar] a')?.getAttribute('href')).toBe('#get-the-kit');
  });

  it('keeps the skill layout’s styles under its own classes, so a guide that loads skills.css draws as before', () => {
    const css = read('./skills.css');
    const own = css.slice(css.lastIndexOf('/*', css.indexOf('A skill page in the library')));
    const rules = own.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{/g) ?? [];
    const selectors = rules
      .map((r) => r.replace('{', '').trim())
      .filter((r) => !r.startsWith('@'))
      .flatMap((r) => r.split(','))
      .map((sel) => sel.trim())
      .filter(Boolean);
    expect(selectors.length).toBeGreaterThan(50);
    for (const sel of selectors) expect(sel, sel).toMatch(/^\.sk(-[a-z0-9-]+)?(?![a-z0-9-])/);
  });

  it('shows a long copy block’s first lines in a setup step, so Back and Next stay near it (D-072)', () => {
    const rule = read('./skills.css').match(/\.sk \.setup-body \.chip-block-text \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('max-height: 264px');
    expect(rule).toContain('overflow: hidden');
    // Clipped for the eye only: the button still holds, and copies, every word.
    const tss = parse(guideFor('task-sync-starter'));
    expect(tss.querySelector('.setup-body .chip-block-text')?.textContent).toBe(TASK_SYNC_PROMPT);
  });

  it('keeps the card beside the sample in view only until it holds the setup', () => {
    const css = read('./skills.css');
    expect(css).toMatch(/\.sk \.optin \{\s*position: sticky;/);
    // A paid skill's card holds its setup from the start (D-101), so it never sticks.
    expect(css).toMatch(/\.sk \.optin\[data-state='unlocked'\],\s*\.sk \.optin\[data-skill-library\] \{\s*position: static;/);
    expect(css).toMatch(/\.sk \.optin:has\(\.unlocked:target\) \{\s*position: static;/);
  });
});

describe('the stylesheet', () => {
  const css = read('./guides.css');

  it('hides the download until the visitor opts in, by script or by the no-JS 303', () => {
    expect(css).toMatch(/\.unlocked \{\s*display: none;\s*\}/);
    expect(css).toMatch(/\.optin\[data-state='unlocked'\] \.unlocked,\s*\.unlocked:target \{\s*display: flex;/);
    expect(css).toMatch(/\.optin\[data-state='unlocked'\] \.locked \{\s*display: none;/);
    expect(css).toMatch(/\.optin:has\(\.unlocked:target\) \.locked \{\s*display: none;/);
  });

  it('shows the form error for the no-JS 303 to #guide-error', () => {
    expect(css).toMatch(/\.form-error:target,\s*\.form-error\[data-shown\] \{\s*display: block;/);
  });

  it('shows the handoff to a computer on a touch screen only (D-045)', () => {
    expect(css).toMatch(/\.handoff \{\s*display: none;/);
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.handoff \{\s*display: flex;/);
  });

  it('never hides the empty toast with display: none, which would silence the next "Copied" (D-045)', () => {
    const empty = css.match(/\.toast:empty \{([^}]*)\}/)?.[1] ?? '';
    expect(empty).toContain('opacity: 0');
    expect(empty).not.toContain('display');
  });
});

describe('esc', () => {
  it('escapes what it renders', () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});
