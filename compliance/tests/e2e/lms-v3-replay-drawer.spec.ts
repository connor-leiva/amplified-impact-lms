import { test, expect, type Browser, type Page } from '@playwright/test';
import { APP_BASE } from '../../lib/prepare';
// `compliance/` can't resolve `@ai/core`, so these are relative.
import { courseFor, courseSessions } from '../../../packages/core/src/course';
import { planContentV2 } from '../../../packages/core/seed/content-v2';
import { planCopyV1 } from '../../../packages/core/seed/copy-v1';
import { seedProduction } from '../../../packages/core/seed/curriculum';
import { planReleaseV1 } from '../../../packages/core/seed/release-plan-v1';

// D-277: a session's replay in a drawer on the v3 week page and the Schedule, in the both-flags-on fixture build
// (`pnpm e2e:v3`). Watch replay opens it on the page (never a link back to the week), a side sheet on a desktop and a
// bottom sheet on a phone; `?replay=<sessionId>` opens it on load; Esc and Close shut it and take the query off; a
// recording on another site is a card whose button opens it in a new tab.

const NOW = '2026-12-05T10:00:00-07:00';
const UPLOAD = 'https://learn.example.test/api/files/course/uploads/2026/12/0f4c2a1e-1111-4222-8333-444455556666.mp4';
const ZOOM = 'https://us02web.zoom.us/rec/share/week-one-office-hours';
const seeded = planContentV2(planCopyV1(planReleaseV1(seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } })).db).db).db;
const week1 = courseSessions(seeded)
  .filter((s) => s.week === 1)
  .sort((a, b) => a.start - b.start);
const BUILD = week1.find((s) => s.kind === 'build')!;
const OFFICE = week1.find((s) => s.kind !== 'build')!;
// The learner's sessions as the shell hands them over once their snapshot carries the replay links (`withLiveState`).
const course = {
  open: true,
  preview: false,
  prelaunch: false,
  course: courseFor(seeded, Date.parse(NOW), { open: true, preview: false }),
  sessions: courseSessions(seeded).map((s) =>
    s.id === BUILD.id ? { ...s, replay: 'ready', replayUrl: UPLOAD } : s.id === OFFICE.id ? { ...s, replay: 'ready', replayUrl: ZOOM } : s,
  ),
  copy: Object.fromEntries((seeded.copy ?? []).filter((c) => c.audience === 'learner').map((c) => [c.key, c.value])),
};

async function visit(browser: Browser, path: string, width = 1280, height = 900): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: 'America/Denver', locale: 'en-US' });
  await ctx.route('**/api/course', (r) => r.fulfill({ json: course }));
  await ctx.route('**/api/offer', (r) => r.fulfill({ json: { carts: [] } }));
  // The fixture build has no API: the recording itself isn't what these check.
  await ctx.route('**/api/files/course/**', (r) => r.fulfill({ status: 404, json: { error: 'No such file' } }));
  const page = await ctx.newPage();
  await page.goto(`${APP_BASE}${path}${path.includes('?') ? '&' : '?'}as=owner&now=${encodeURIComponent(NOW)}`);
  await page.waitForSelector('body[data-app-ready="true"]');
  return { page, close: () => ctx.close() };
}

const replayParam = (page: Page) => new URL(page.url()).searchParams.get('replay');

test.describe('the session replay drawer with LMS v3 on (D-277)', () => {
  test('Watch replay on the week page opens a side sheet in place; Esc closes it', async ({ browser }) => {
    const { page, close } = await visit(browser, '/learn/week/1');
    const watch = page.locator('a.sc-replay', { hasText: 'Watch replay' });
    await expect(watch).toHaveCount(2);
    await expect(watch.first()).toHaveAttribute('href', `/learn/week/1?replay=${BUILD.id}`);
    await watch.first().click();
    const dialog = page.getByRole('dialog', { name: `Replay of ${BUILD.title}` });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#rd-host')).toHaveAttribute('data-drawer', 'open');
    expect(new URL(page.url()).pathname).toBe('/learn/week/1');
    expect(replayParam(page)).toBe(BUILD.id);
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(BUILD.title);
    await expect(dialog.locator('video')).toHaveAttribute('src', /^\/api\/files\/course\/uploads\/2026\/12\/.+\.mp4$/);
    // A side sheet: the whole height, on the right.
    await page.waitForTimeout(500);
    const box = (await dialog.boundingBox())!;
    expect(Math.round(box.y)).toBe(0);
    expect(Math.round(box.height)).toBe(900);
    expect(box.x).toBeGreaterThan(1280 - 760);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(replayParam(page)).toBeNull();
    await close();
  });

  test('?replay=<id> opens it on load; on a phone it is a bottom sheet, and Close shuts it', async ({ browser }) => {
    const { page, close } = await visit(browser, `/learn/week/1?replay=${BUILD.id}`, 390, 844);
    const dialog = page.getByRole('dialog', { name: `Replay of ${BUILD.title}` });
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(600);
    const box = (await dialog.boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.width)).toBe(390);
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(844);
    expect(box.y).toBeGreaterThan(0);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    expect(replayParam(page)).toBeNull();
    await close();
  });

  test('a recording on another site, from the Schedule: a card whose button opens it in a new tab', async ({ browser }) => {
    const { page, close } = await visit(browser, '/learn/schedule');
    const watch = page.locator(`a.sc-replay[href="/learn/schedule?replay=${OFFICE.id}"]`);
    await expect(watch).toHaveCount(1);
    await watch.click();
    const dialog = page.getByRole('dialog', { name: `Replay of ${OFFICE.title}` });
    await expect(dialog).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/learn/schedule');
    await expect(dialog.locator('video')).toHaveCount(0);
    const out = dialog.getByRole('link', { name: 'Watch Replay' });
    await expect(out).toHaveAttribute('href', ZOOM);
    await expect(out).toHaveAttribute('target', '_blank');
    await expect(out).toHaveAttribute('rel', 'noopener');
    await expect(dialog).toContainText('Watch on Zoom');
    await close();
  });
});
