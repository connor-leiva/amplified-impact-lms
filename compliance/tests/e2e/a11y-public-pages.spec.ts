import { test, expect, type Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_BASE } from '../../lib/prepare';
import { expectAccessible } from '../../lib/a11y';

// D-299: the public marketing pages hold WCAG 2.1 AA, MODERATE rules included (`includeModerate`: landmarks, one h1,
// unique landmark names, the label in the name), at a desktop and a phone width. These are the static pages the
// fixture build writes beside the app (`vite.ai101.config.ts`), opened as files, as `home-v3.spec.ts` opens
// `/home.html`. The fixture server has no API, so every call answers 503, as on the homepage spec.
//
// Also here, because they are about the same pages: a keyboard user's first Tab lands on the skip link, which goes to
// `#main`, and no page in the build ever starts a <video> with sound (WCAG 1.4.2).

const WIDTHS = [1280, 390] as const;

/**
 * The pages: the homepage and the www pages, /ai101, the offer, one guide of each template family (a free skill's
 * guided page, a free guide, the kit, a Grok Bot template), the legal pages and the Accessibility Statement.
 * /agreement is scanned, read only.
 */
const PAGES = [
  'home.html',
  'pricing.html',
  'about.html',
  'library.html',
  'free.html',
  'agents.html',
  'teams.html',
  'team-build.html',
  'insiders.html',
  'ai101.html',
  'offer.html',
  'l10-meeting-prep.html',
  'perfect-week.html',
  'task-sync-starter.html',
  'commission-tie-out.html',
  'privacy.html',
  'terms.html',
  'agreement.html',
  'accessibility.html',
] as const;

async function open(page: Page, file: string, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  const res = await page.goto(`${APP_BASE}/${file}`);
  expect(res?.status(), file).toBe(200);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('public pages: WCAG 2.1 AA with moderate rules (D-299)', () => {
  for (const file of PAGES) {
    for (const width of WIDTHS) {
      test(`${file} at ${width}`, async ({ page }) => {
        await open(page, file, width);
        await expectAccessible(page, { includeModerate: true });
      });
    }
  }

  // The guide's sticky sign-up bar shows on a phone only once the sign-up card is out of view, so the scans above never
  // see it. Scrolled past the card, it is a named region, not content outside every landmark.
  test('a guide’s sign-up bar, shown at 390, sits in a landmark', async ({ page }) => {
    // The kit's page carries one (a Skill Library page, such as /l10-meeting-prep, has none).
    await open(page, 'task-sync-starter.html', 390);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.locator('[data-sk-bar]')).toBeVisible();
    await expect(page.locator('[data-sk-bar]')).toHaveAttribute('role', 'region');
    await expectAccessible(page, { includeModerate: true });
  });

  test('nothing scrolls sideways on the homepage at 320 (WCAG 1.4.10)', async ({ page }) => {
    await open(page, 'home.html', 320);
    const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(scroll).toBeLessThanOrEqual(client);
  });
});

test.describe('the keyboard on a public page (WCAG 2.4.1)', () => {
  for (const file of ['home.html', 'pricing.html', 'l10-meeting-prep.html'] as const) {
    test(`${file}: the first Tab reaches the skip link, and it goes to #main`, async ({ page }) => {
      await open(page, file, 1280);
      await page.keyboard.press('Tab');
      const first = await page.evaluate(() => {
        const a = document.activeElement as HTMLAnchorElement | null;
        return { tag: a?.tagName ?? '', href: a?.getAttribute('href') ?? '', text: (a?.textContent ?? '').trim() };
      });
      expect(first.tag).toBe('A');
      expect(first.href).toBe('#main');
      expect(first.text).toMatch(/skip/i);
      await expect(page.locator('#main')).toHaveCount(1);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#main$/);
    });
  }
});

// WCAG 1.4.2: a video that starts on its own starts muted. Every page the build writes, from its own HTML: the
// marketing pages are the web app's top-level `*.html` entries (the SPA's `index.html` aside), each served as built.
const ENTRIES = readdirSync(fileURLToPath(new URL('../../../apps/web/', import.meta.url))).filter((f) => f.endsWith('.html') && f !== 'index.html');

test('no page in the build autoplays a <video> with sound (WCAG 1.4.2)', async ({ request }) => {
  expect(ENTRIES.length).toBeGreaterThan(20);
  const loud: string[] = [];
  for (const file of ENTRIES) {
    const res = await request.get(`${APP_BASE}/${file}`);
    expect(res.status(), file).toBe(200);
    for (const tag of (await res.text()).match(/<video\b[^>]*>/gi) ?? []) {
      if (/\sautoplay\b/i.test(tag) && !/\smuted\b/i.test(tag)) loud.push(`${file}: ${tag}`);
    }
  }
  expect(loud).toEqual([]);
});
