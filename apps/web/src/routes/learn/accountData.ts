// What the Account page reads (D-178), beyond what the shell already hands it (the snapshot, the viewer
// and the course), and its one write (D-285):
//
//   GET /api/skills         the bought plans, the access groups and each skill's state (D-079, D-148)
//   GET /api/auth/password  whether the viewer has a password, and when it was last set (D-132)
//   GET /api/me/sms         the learner's mobile number and two SMS opt-ins (D-285, D-288); learners only
//   PUT /api/me/sms         a save of those three, from the Profile card's form
//
// Each is null when it doesn't answer with JSON: signed out, the fixture build (no API), or a failure.
// The page then draws what the snapshot alone supports.

import { useSuspenseQuery } from '@tanstack/react-query';
import { SMS_OPTIN } from '@ai/core/sms-consent';
import type { AccountRead, BillingRead, BillingSkill, PasswordRead, SmsRead } from './Account.vm';

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** `GET /api/skills`'s body, kept to the fields the page reads. */
export function asBilling(body: unknown): BillingRead | null {
  if (!isObj(body) || !Array.isArray(body.skills)) return null;
  return {
    plans: arr(body.plans)
      .filter(isObj)
      .map((p) => ({ kind: String(p.kind ?? ''), status: String(p.status ?? ''), paidThrough: typeof p.paidThrough === 'number' ? p.paidThrough : null })),
    accessGroups: arr(body.accessGroups)
      .filter(isObj)
      .filter((g) => typeof g.id === 'string' && typeof g.name === 'string')
      .map((g) => ({ id: g.id as string, name: g.name as string })),
    skills: arr(body.skills)
      .filter(isObj)
      .map((s) => ({ sets: s.sets as BillingSkill['sets'], state: s.state as BillingSkill['state'] })),
  };
}

/** `GET /api/auth/password`'s body. */
export function asPassword(body: unknown): PasswordRead | null {
  if (!isObj(body) || typeof body.hasPassword !== 'boolean') return null;
  return { hasPassword: body.hasPassword, changedAt: typeof body.changedAt === 'number' ? body.changedAt : null };
}

/** `GET /api/me/sms`'s body, or null (no API, not a learner, a failure): the form is then not drawn. */
export function asSms(body: unknown): SmsRead | null {
  if (!isObj(body) || typeof body.consent !== 'boolean' || typeof body.version !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  return {
    phone: typeof body.phone === 'string' ? body.phone : null,
    consent: body.consent,
    consentAt: num(body.consentAt),
    optedOutAt: num(body.optedOutAt),
    // D-288: box 2. An answer from before the split has none, which is unticked.
    marketing: body.marketing === true,
    marketingAt: num(body.marketingAt),
    marketingOptedOutAt: num(body.marketingOptedOutAt),
    version: body.version,
  };
}

export async function fetchAccount(): Promise<AccountRead> {
  const [skills, password, sms] = await Promise.all([getJson('/api/skills'), getJson('/api/auth/password'), getJson('/api/me/sms')]);
  return { billing: asBilling(skills), password: asPassword(password), sms: asSms(sms) };
}

/** What a save answers: the record as it now stands, or why it was refused and against which field. */
export type SmsSave = { kind: 'saved'; sms: SmsRead } | { kind: 'refused'; error: string; field: 'phone' | 'consent' | null };

export const SMS_SAVE_FAILED = 'That did not save.';

/** `PUT /api/me/sms`: the number as typed, both boxes, the version of the words shown, and this page's address. */
export async function saveSms(input: { phone: string; consent: boolean; marketing: boolean }, sourceUrl: string): Promise<SmsSave> {
  let res: Response;
  try {
    res = await fetch('/api/me/sms', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ phone: input.phone, consent: input.consent, marketing: input.marketing, version: SMS_OPTIN.version, sourceUrl }),
    });
  } catch {
    return { kind: 'refused', error: SMS_SAVE_FAILED, field: null };
  }
  const json: unknown = await res.json().catch(() => null);
  const sms = res.ok ? asSms(json) : null;
  if (sms) return { kind: 'saved', sms };
  const error = isObj(json) && typeof json.error === 'string' && json.error ? json.error : SMS_SAVE_FAILED;
  const field = isObj(json) && (json.field === 'phone' || json.field === 'consent') ? json.field : null;
  return { kind: 'refused', error, field };
}

export const ACCOUNT_KEY = ['learn', 'account'] as const;

/** The three reads, once per visit to the page. */
export function useAccount(): AccountRead {
  return useSuspenseQuery({ queryKey: ACCOUNT_KEY, queryFn: fetchAccount, staleTime: 30_000 }).data;
}
