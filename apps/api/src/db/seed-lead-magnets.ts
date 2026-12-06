// Revenue › Lead Magnets' seed (D-291): made-up visits, opt-ins, opens and purchases for the five free skills, so the
// page can be seen, and screenshot, on a local database. Run it with `pnpm --filter @ai/api db:seed:lead-magnets`.
//
// SAMPLE DATA. Every visit and opt-in it writes carries a browser id that starts `seed-` (`SEED_VISITOR_PREFIX`), which
// no browser can send: the visit beacon and the opt-ins take a browser id only as 32 hex characters. So the page marks
// its report Sample Data while any of these rows is in the database (`holdsSeedRows`, console/lead-magnets.ts). It
// writes no `lead_visitors` row, whose id must be a real browser's.
//
// NO ONE IS REAL, AND NOTHING LEAVES. Every address is `@example.com`. The learners are `invited`, which no reminder,
// digest or announcement mails and the sign-in copy to GoHighLevel never queues. Every opt-in and purchase is written
// past its last GoHighLevel attempt (`MAX_ATTEMPTS`), so no sync job ever claims one: nothing reaches GoHighLevel and no
// workflow is triggered. One test account (`users.is_test`) visits and opts in, which the page must leave out.
//
// IT REFUSES in production, and on a database that already holds any visit or any opt-in from the five pages: made-up
// rows never sit beside real ones, and it never runs twice. The rows are the same on every run (a seeded generator),
// laid out over the 34 days before now (`FIXED_NOW` when set).

import { pathToFileURL } from 'node:url';
import { sql } from 'drizzle-orm';
import { programDay } from '@ai/core/console-usage';
import { LEAD_MAGNET_PAGES, SEED_VISITOR_PREFIX } from '@ai/core/lead-attribution';
import type { LeadMagnetPage } from '@ai/core/lead-attribution';
import { skillIdOfPage } from '@ai/core/skill-guides';
import { MAX_ATTEMPTS } from '../jobs/ghl-sync';
import { clock } from '../lib/clock';
import { close, getDb } from './client';
import type { Database } from './client';
import { ai101Waitlist, leadVisits, skillOpensDaily, skillPurchases, users } from './schema';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How many days of visits, ending now: tracking "began" 34 days ago. */
export const SEED_DAYS = 34;

/** Each page's share of visits and its opt-in rate. */
const PAGES: readonly { page: LeadMagnetPage; weight: number; rate: number; keyword: string }[] = [
  { page: 'ai-brain-setup', weight: 0.34, rate: 0.3, keyword: 'brain' },
  { page: 'voice-profile', weight: 0.24, rate: 0.34, keyword: 'voice' },
  { page: 'perfect-week', weight: 0.16, rate: 0.22, keyword: 'week' },
  { page: 'ai-brain-tuneup', weight: 0.15, rate: 0.2, keyword: 'tuneup' },
  { page: 'inbox-meeting-follow-through', weight: 0.11, rate: 0.18, keyword: 'inbox' },
];

/** Where visits come from: tags, `?src=` and the referring host. The last has no tags (direct). */
const SOURCES: readonly { weight: number; source: string | null; medium: string | null; campaign: boolean; content: boolean; src: string | null; referrer: string | null }[] = [
  { weight: 0.46, source: 'instagram', medium: 'dm', campaign: true, content: true, src: 'ig', referrer: 'l.instagram.com' },
  { weight: 0.14, source: 'instagram', medium: 'bio', campaign: true, content: false, src: 'ig', referrer: 'l.instagram.com' },
  { weight: 0.09, source: 'instagram', medium: 'story', campaign: true, content: true, src: 'ig', referrer: 'l.instagram.com' },
  { weight: 0.08, source: 'facebook', medium: 'dm', campaign: true, content: true, src: 'fb', referrer: 'l.facebook.com' },
  { weight: 0.05, source: 'newsletter', medium: 'email', campaign: true, content: false, src: null, referrer: null },
  { weight: 0.18, source: null, medium: null, campaign: false, content: false, src: null, referrer: null },
];

/** Paid skills a few people buy after opting in, at $37. */
const PAID_SKILLS = ['appointment-follow-up', 'database-health-check', 'pricing-conversation-prep', 'listing-appointment-prep'] as const;
const SKILL_CENTS = 3700;

export type SeedVisit = typeof leadVisits.$inferInsert;
export type SeedSignup = typeof ai101Waitlist.$inferInsert;
export type SeedUser = typeof users.$inferInsert;
export type SeedOpen = typeof skillOpensDaily.$inferInsert;
export type SeedPurchase = typeof skillPurchases.$inferInsert;

export interface LeadMagnetSeed {
  visits: SeedVisit[];
  signups: SeedSignup[];
  users: SeedUser[];
  opens: SeedOpen[];
  purchases: SeedPurchase[];
}

/** mulberry32: a small seeded generator, so every run writes the same rows. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed row's browser id: never 32 hex characters, so never a browser's. */
export const seedVisitorId = (n: number): string => `${SEED_VISITOR_PREFIX}${String(n).padStart(5, '0')}`;

/** The rows, relative to `now`. Pure: the same `now` gives the same rows. */
export function leadMagnetSeedRows(now: number): LeadMagnetSeed {
  const random = generator(291);
  const between = (lo: number, hi: number): number => lo + Math.floor(random() * (hi - lo + 1));
  const gauss = (mean: number, sd: number): number => mean + sd * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const pick = <T extends { weight: number }>(items: readonly T[]): T => {
    let r = random() * items.reduce((s, x) => s + x.weight, 0);
    for (const it of items) {
      r -= it.weight;
      if (r <= 0) return it;
    }
    return items[items.length - 1] as T;
  };

  const out: LeadMagnetSeed = { visits: [], signups: [], users: [], opens: [], purchases: [] };
  const ghlDone = { ghlAttempts: MAX_ATTEMPTS };
  let visitors = 0;
  let signups = 0;
  let learners = 0;

  for (let d = SEED_DAYS - 1; d >= 0; d--) {
    // A ramp, a campaign bump in the second week back, and a weekend dip.
    const weekday = new Date(`${programDay(now - d * DAY)}T12:00:00Z`).getUTCDay();
    const base = (22 + (SEED_DAYS - 1 - d) * 0.9 + (d >= 4 && d <= 11 ? 18 : 0)) * (weekday === 0 || weekday === 6 ? 0.7 : 1);
    const count = Math.max(0, Math.round(gauss(base, base * 0.15)));
    for (let i = 0; i < count; i++) {
      const p = pick(PAGES);
      const s = pick(SOURCES);
      const tags = {
        utmSource: s.source,
        utmMedium: s.medium,
        utmCampaign: s.campaign ? `free-${p.page}` : null,
        utmContent: s.content ? p.keyword : null,
      };
      const at = d > 0 ? now - d * DAY - between(0, DAY - 1) : now - between(MINUTE, 10 * HOUR);
      const vid = seedVisitorId(++visitors);
      out.visits.push({ at, day: programDay(at), visitorId: vid, page: p.page, ...tags, src: s.src, referrer: s.referrer });
      // Some come back to the same page later, with no tags the second time.
      if (random() < 0.18) {
        const again = at + between(2, 30) * HOUR;
        if (again < now) out.visits.push({ at: again, day: programDay(again), visitorId: vid, page: p.page, utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null, src: null, referrer: null });
      }
      if (random() >= p.rate * (s.medium === 'dm' ? 1.3 : 1)) continue;
      const n = ++signups;
      const optedIn = at + between(30_000, 15 * MINUTE);
      if (optedIn >= now) continue;
      const email = `seed-lead-${n}@example.com`;
      out.signups.push({ id: `wl_seed_${n}`, firstName: 'Sample', email, source: p.page, src: s.src, createdAt: optedIn, visitorId: vid, ...tags, ...ghlDone });
      // About half of those whose skill opens in the learner's account open it there.
      const skill = skillIdOfPage(p.page);
      if (skill !== null && p.page !== 'voice-profile' && random() < 0.52) {
        const k = ++learners;
        const id = `u_seed_lead_${k}`;
        out.users.push({ id, email, name: `Sample Learner ${k}`, kind: 'learner', tier: 'agent', role: 'Agent', status: 'invited', joined: optedIn + 2 * MINUTE, seq: 5000 + k });
        const opened = optedIn + between(5, 600) * MINUTE;
        if (opened < now) out.opens.push({ day: programDay(opened), userId: id, skillId: skill, count: 1 });
      }
      if (random() < 0.07) {
        const bought = optedIn + between(1, 72) * HOUR;
        if (bought < now) {
          out.purchases.push({ id: `sp_seed_${n}`, skillId: PAID_SKILLS[n % PAID_SKILLS.length] as string, stripeSessionId: `cs_seed_${n}`, amount: SKILL_CENTS, purchasedAt: bought, email, ...ghlDone });
        }
      }
    }
  }

  // One test account's visits and opt-in, which the page must leave out.
  const testAt = now - 3 * DAY;
  const testVid = `${SEED_VISITOR_PREFIX}test`;
  const testTags = { utmSource: 'instagram', utmMedium: 'dm', utmCampaign: 'free-perfect-week', utmContent: 'week' };
  out.users.push({ id: 'u_seed_lead_test', email: 'seed-lead-test@example.com', name: 'Sample Test Account', kind: 'learner', tier: 'agent', role: 'Agent', status: 'invited', joined: testAt, seq: 9999, isTest: true });
  for (let i = 0; i < 4; i++) {
    const at = testAt + i * HOUR;
    out.visits.push({ at, day: programDay(at), visitorId: testVid, page: 'perfect-week', ...testTags, src: 'ig', referrer: null });
  }
  out.signups.push({ id: 'wl_seed_test', firstName: 'Sample', email: 'seed-lead-test@example.com', source: 'perfect-week', src: 'ig', createdAt: testAt + MINUTE, visitorId: testVid, ...testTags, ...ghlDone });
  return out;
}

/** Thrown instead of seeding; the message says why. */
export class LeadMagnetSeedRefused extends Error {}

const pages = sql.join(LEAD_MAGNET_PAGES.map((p) => sql`${p}`), sql`, `);

const inChunks = async <T>(rows: readonly T[], write: (chunk: T[]) => Promise<unknown>): Promise<void> => {
  for (let i = 0; i < rows.length; i += 500) await write(rows.slice(i, i + 500));
};

/** Loads the rows in one transaction, or refuses (see the header). Returns how many of each it wrote. */
export async function seedLeadMagnets(db: Database, now: number, env: NodeJS.ProcessEnv = process.env): Promise<Record<keyof LeadMagnetSeed, number>> {
  if (env.NODE_ENV === 'production') throw new LeadMagnetSeedRefused('Refusing to seed Lead Magnets: NODE_ENV is production. The seed is made-up data for a local database.');
  const rows = leadMagnetSeedRows(now);
  await db.transaction(async (tx) => {
    const [held] = (await tx.execute(
      sql`select exists (select 1 from lead_visits) or exists (select 1 from ai101_waitlist where source in (${pages})) as held`,
    )) as unknown as { held: boolean }[];
    if (held?.held) {
      throw new LeadMagnetSeedRefused(
        'Refusing to seed Lead Magnets: the database already has visits or opt-ins from the five free-skill pages. It loads only into a database with none, so made-up rows never sit beside real ones.',
      );
    }
    await inChunks(rows.visits, (c) => tx.insert(leadVisits).values(c));
    await inChunks(rows.signups, (c) => tx.insert(ai101Waitlist).values(c));
    await inChunks(rows.users, (c) => tx.insert(users).values(c).onConflictDoNothing());
    await inChunks(rows.opens, (c) => tx.insert(skillOpensDaily).values(c).onConflictDoNothing());
    await inChunks(rows.purchases, (c) => tx.insert(skillPurchases).values(c).onConflictDoNothing());
  });
  return { visits: rows.visits.length, signups: rows.signups.length, users: rows.users.length, opens: rows.opens.length, purchases: rows.purchases.length };
}

async function main(): Promise<void> {
  try {
    const n = await seedLeadMagnets(getDb(), clock.now());
    process.stdout.write(`Seeded Lead Magnets (sample data): ${n.visits} visits, ${n.signups} opt-ins, ${n.users} learners, ${n.opens} opens, ${n.purchases} purchases.\n`);
  } catch (e) {
    process.exitCode = 1;
    process.stderr.write(`${e instanceof LeadMagnetSeedRefused ? e.message : 'The Lead Magnets seed failed; nothing was written.'}\n`);
    if (!(e instanceof LeadMagnetSeedRefused)) throw e;
  } finally {
    await close();
  }
}

const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(entry).href === import.meta.url) void main();
