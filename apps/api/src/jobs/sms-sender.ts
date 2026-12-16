// The SMS sender's loop (D-290): every SMS_TICK_MS, one pass. First any session reminder whose time has come is
// queued (`enqueueDueReminders`), one row per opted-in learner. Then `runSmsSender` (sms/messages.ts) sends what is
// still due: those reminders, a confirmation whose first try met a 429, a 5xx or a network error, and anything queued
// whose first try never ran. A confirmation is normally sent seconds after its save, by the save's own background try;
// this loop is its retry. A reminder's first send is this loop.
//
// Armed by the database alone, like the GHL loop: the forms that queue confirmations (the /ai101 waitlist, the
// pre-checkout page) exist whenever a database does, in production's fixture mode too. With SMS_ENABLED off it
// still runs, and each due message is marked `disabled` with what would have been sent in the log, and no Twilio call.
// Nothing here starts, edits or publishes a GoHighLevel workflow.

import { getDb } from '../db/client';
import type { Database } from '../db/client';
import { envSmsDeps, errorReason, runSmsSender } from '../sms/messages';
import type { SmsDeps, SmsLog, SmsSenderRun } from '../sms/messages';
import { enqueueDueReminders } from '../sms/reminders';

export const SMS_TICK_MS = 30_000;

export interface SmsSender {
  readonly running: boolean;
  stop(): Promise<void>;
}

const OFF: SmsSender = { running: false, stop: async () => {} };

export interface SmsPass extends SmsSenderRun {
  reminders: number;
  reminderMessages: number;
  missed: number;
}

/** One pass: queue due session reminders, then send every message that is due. A queue failure does not skip the send. */
export async function runSmsPass(db: Database, deps: SmsDeps): Promise<SmsPass> {
  let reminders = 0;
  let reminderMessages = 0;
  let missed = 0;
  try {
    const queued = await enqueueDueReminders(db, deps.now(), deps.log);
    reminders = queued.reminders;
    reminderMessages = queued.messages;
    missed = queued.missed;
  } catch (err) {
    deps.log.error({ reason: errorReason(err) }, 'Session reminder queue failed; the next tick retries');
  }
  const run = await runSmsSender(db, deps);
  return { ...run, reminders, reminderMessages, missed };
}

export function startSmsSender(options: { database: boolean; log: SmsLog; db?: () => Database; intervalMs?: number; signals?: readonly NodeJS.Signals[] }): SmsSender {
  if (!options.database) return OFF;
  const { log } = options;
  let inFlight: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  const fire = (): void => {
    if (inFlight) return;
    inFlight = runSmsPass((options.db ?? getDb)(), envSmsDeps(log))
      .then((run) => {
        if (run.claimed > 0 || run.interrupted > 0 || run.reminders > 0 || run.missed > 0) log.info({ ...run }, 'SMS sender tick');
      })
      .then(
        () => {},
        (err: unknown) => log.error({ reason: errorReason(err) }, 'SMS sender tick failed; the next tick retries'),
      )
      .finally(() => {
        inFlight = null;
      });
  };

  timer = setInterval(fire, options.intervalMs ?? SMS_TICK_MS);
  timer.unref();
  log.info({ intervalMs: options.intervalMs ?? SMS_TICK_MS }, 'SMS sender started');

  const signals = options.signals ?? (['SIGTERM', 'SIGINT'] as const);
  const handler = (): void => void stop();
  for (const s of signals) process.once(s, handler);

  async function stop(): Promise<void> {
    if (timer) clearInterval(timer);
    timer = null;
    for (const s of signals) process.off(s, handler);
    if (inFlight) await inFlight;
  }
  return {
    get running() {
      return timer !== null;
    },
    stop,
  };
}
