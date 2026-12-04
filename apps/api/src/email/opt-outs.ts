// D-279: the CAN-SPAM opt-out list (`email_opt_outs`). Read by the transport before every non-transactional send
// (registered with `setSuppressionCheck` at startup), written by the unsubscribe route. See `unsubscribe.ts`.

import { eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { getDb } from '../db/client';
import { emailOptOuts } from '../db/schema';
import { clock } from '../lib/clock';
import { normalizeEmail } from './unsubscribe';

export type OptOutSource = 'link' | 'one-click';

/** Whether this address unsubscribed from non-transactional email. */
export async function isOptedOut(email: string, db: Database = getDb()): Promise<boolean> {
  const [row] = await db.select({ email: emailOptOuts.email }).from(emailOptOuts).where(eq(emailOptOuts.email, normalizeEmail(email))).limit(1);
  return row !== undefined;
}

/** Record the opt-out. Idempotent: the first time and its source are kept. */
export async function recordOptOut(email: string, source: OptOutSource, db: Database = getDb(), now: number = clock.now()): Promise<void> {
  await db
    .insert(emailOptOuts)
    .values({ email: normalizeEmail(email), optedOutAt: now, source })
    .onConflictDoNothing({ target: emailOptOuts.email });
}

/** Every opted-out address, oldest first. For tests and support. */
export async function optOuts(db: Database = getDb()): Promise<{ email: string; optedOutAt: number; source: string }[]> {
  return db.select().from(emailOptOuts).orderBy(sql`${emailOptOuts.optedOutAt} asc`);
}
