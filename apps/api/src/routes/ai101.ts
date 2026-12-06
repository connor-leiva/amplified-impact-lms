// The public /ai101 page and its December waitlist — the eXpCon 2026 kit page for "Sounds Like You,
// Looks Like You: AI 101 for Agents". DECISIONS.md D-028, and D-034 for the consent it records.
//
//   GET  /ai101                     → the built page, from memory; 304 on a matching ETag
//   GET  /AI101, /ai-101, /ai101/   → 301 to /ai101, query string kept byte for byte
//   GET  /waitlist, /waitlist/      → 302 to /ai101?src=waitlist#waitlist (D-037): the waitlist screen
//                                     directly, for the slide and QR code at the end of the session
//   POST /api/ai101/waitlist        → JSON: 201 { ok: true } or 400 { error, field }
//                                     a no-JS form: 303 to /ai101#waitlist-joined or #waitlist-error
//   POST /api/<guide slug>          → the same route for each free guide's opt-in (D-038, D-039):
//                                     its own source, no SMS, and its own landing spots; /retool's
//                                     also takes a team size and the December box (D-046)
//
// The page itself is built by `apps/web` (`vite.ai101.config.ts`) into ONE self-contained file,
// `dist/ai101.html`: its stylesheet and its one module script are inlined, and only the fonts are
// separate requests. `server.ts` reads that file once at boot and hands it to `build()`; this file
// never touches the disk, which is what keeps every route here testable through `app.inject` with a
// page string of the test's own choosing.
//
// ================================================================================================
// WHY THE PAGE AND ITS REDIRECTS ARE EXEMPT FROM § 9.4's LIMIT
// ================================================================================================
// § 9.4's global limit is 100 a minute per session, falling back to per IP — and the people opening
// this page are a conference room on venue Wi-Fi, behind one NAT address, scanning the same QR code
// inside the same minute. Under the global limit the 101st attendee would get a 429 instead of the
// prompts, which is the one failure the spec's "loads fast on bad conference Wi-Fi" cannot survive.
//
// Exempting it costs nothing worth limiting: the response is a string already in memory, no
// database is touched, and a repeat visit is a 304 with no body. The redirects are exempt for the
// same reason — someone typing `/AI101` from the slide is the same attendee on the same NAT.
//
// ================================================================================================
// WHY THE WAITLIST IS PUBLIC, AND HAS ITS OWN LIMIT
// ================================================================================================
// Gate 7's rule is "an unauthenticated call to any /api/* route except /api/health, /api/auth/* and
// /api/events returns 401". This route is a documented exception: the spec is explicit that the
// page needs "no login, no account", and the waitlist is how a stranger leaves an address. What
// stands in for the session guard is narrower than a session and is all a public form needs —
//
//   - the same-origin check (`requireSameOrigin`, the half of § 9.4's CSRF rule that applies to a
//     request with no cookie to ride: it stops another site's page posting into this table),
//   - the honeypot, which drops the form-filling bots that do not run the page's script, and
//   - its OWN rate limit, 300 a minute per key, in place of the global 100. The key is the global
//     one (`rateLimitKey`: the session if there is one, else the IP), so the venue NAT is again the
//     case that sizes it: a room filling the form in the same minute must not be refused by a
//     budget meant for one person's tab. 300 is three times the global budget and still stops a
//     single host flooding the table.
//
// `test/authz.test.ts` classifies the route as open and proves it does not answer 401, so the
// exception is a measured property rather than a sentence here.
//
// ================================================================================================
// WHY THE WAITLIST HAS ITS OWN FLAG, AND NOT `fixtureOnly`
// ================================================================================================
// Production runs `VITE_DATA_SOURCE=fixture` WITH a `DATABASE_URL`, so `build()`'s fixture guard is
// on there and every route inside it does not exist. The waitlist needs a database and nothing else
// — no session, no snapshot, no core — so it is registered whenever one is configured, which is
// what `BuildOptions.waitlist` says and what `server.ts` derives from `DATABASE_URL`. The opposite
// environment matters just as much: the demo deploy is fixture mode with NO database, and there the
// route must not exist at all (a 404) rather than exist and throw `DatabaseConfigError` on the first
// sign-up. The page and its redirects need neither, so they are registered in both modes.
//
// ================================================================================================
// WHY THE PAGE SETS `Referrer-Policy: same-origin`
// ================================================================================================
// helmet sets `no-referrer` on every response, and under that policy a browser serializes the
// `Origin` of a plain HTML form POST as the literal string `null` — which `originIsAllowed` rejects,
// on purpose (it is what a sandboxed iframe sends). A visitor whose script failed to load would
// therefore get a 403 for the one action the no-JS fallback exists to keep working. `same-origin`
// sends the real origin to this site and still sends nothing to any other, which is the property
// `no-referrer` was there for. It is set on the page's response only; every other response keeps
// helmet's default.
//
// ================================================================================================
// THE NO-JS PATH: A SCOPED PARSER, AND A 303
// ================================================================================================
// With the script running, the form posts JSON and the page shows the outcome inline. Without it,
// the browser posts `application/x-www-form-urlencoded`, which Fastify has no parser for and which
// this repository has no plugin for (no new dependencies). So the parser is registered INSIDE an
// encapsulated plugin around this one route — `URLSearchParams`, a small body limit — and nowhere
// else: every other route keeps answering 415 to a form post, which is the half of § 9.4's CSRF rule
// that actually closes the hole (`auth/guard.ts` carries that argument). The answer to a form post
// is a 303 back to the page with a fragment the page styles with `:target`, so the visitor lands on
// "You're on the list." or on the form's error line, never on a JSON body.
//
// ================================================================================================
// WHAT IS NEVER LOGGED
// ================================================================================================
// The name and the address. The success line carries the `src` tag and whether it was a duplicate;
// the honeypot line carries nothing. A failed insert is the trap: drizzle wraps a driver error in a
// `DrizzleQueryError` whose MESSAGE is "Failed query: … params: <every bound value>", so letting it
// reach `app.ts`'s error handler would write the visitor's email and name into the 5xx log line.
// The handler catches it and logs the Postgres error code instead. The phone number is never logged
// either.
//
// ================================================================================================
// CONSENT (D-034)
// ================================================================================================
// Joining is email consent and agreement to the Terms of Service and Privacy Policy, so every row
// records WHICH version of those it agreed to (`terms_version`). Texts are separate: the page's SMS
// box is unchecked and optional, and only a ticked box with a valid mobile number records
// `sms_consent`, together with its proof: the time and the exact words the visitor saw
// (`SMS_CONSENT_TEXT`). The database refuses a "yes" without all three
// (`ai101_waitlist_sms_consent_proof`). A number given without the box is kept, but never texted.
//
// D-287, D-288: the boxes are the two every form that collects a number shows (`SMS_OPTIN` in
// @ai/core/sms-consent, /learn/account's since D-285): box 1 (`smsConsent`: reminders, replay links and
// program updates) and box 2 (`smsMarketing`: offers and promotions), each unchecked and optional, with the
// same words, the same two links under them and the same version. The page sends that version back with a
// ticked box (`smsVersion`), and a ticked box naming any other is refused (a tab opened before the words
// changed), so a consent is never stored under words the visitor did not see. Every submission of the
// waitlist is also one row in `sms_form_consents` (`smsFormRecord`): each box ticked or not, with its own
// words when ticked, the form (`SMS_FORMS`) and its page, and jobs/ghl-sms.ts copies a row with a consent,
// the number and each ticked box's tag, to Amplified Impact's own GoHighLevel location only. The waitlist's
// own row keeps box 1 in its `sms_consent` columns, as before the split; box 2 is in `sms_form_consents`
// alone. The waitlist's own GoHighLevel sync sends neither (jobs/ghl-sync.ts).
//
// ================================================================================================
// TEAM SIZE AND THE DECEMBER BOX (D-046)
// ================================================================================================
// /retool, the page for the "Retool, Don't Replace: AI 101 for Team Owners" talk, is a guide like
// the others, but its form asks two things no other form does: the visitor's TEAM SIZE (a required
// `<select>`, one of `TEAM_SIZES`) and an optional, unchecked box, "Tell me about the December
// leadership track". Which forms ask is `SignUpForm.team`, true for /retool alone, and it works the
// way `sms` does (D-038's rule): a form whose page shows no such field cannot record one, so the
// route drops both before validating, and `validateWaitlist` stores neither unless told the form
// asks. The size is an allow-list, not free text, because it becomes a CRM tag (integrations/ghl.ts),
// and the table's CHECK (`ai101_waitlist_team_size`) refuses anything else. The December box is
// interest, not consent to anything: email consent already comes with joining, so it records only
// whether to tell this person about that track, and nothing has to be proved about it.

import { z } from 'zod';
import { createHash } from 'node:crypto';
import { GUIDE_SLUGS, guideErrorLocation, guideJoinedLocation, guideSignUpPath } from './guide-list';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isJsonContentType, JSON_CONTENT_TYPE, queueMailTask, requireSameOrigin } from '../auth';
import { skillGuidePath } from '@ai/core/skill-guides';
import { FREE_GUIDED_PAGES } from '../billing/self-serve';
import { AUTH_REQUEST_MAX, AUTH_REQUEST_WINDOW, issueSignInLink } from './auth';
import { SMS_FORMS, SMS_OPTIN, smsFormRecord } from '@ai/core/sms-consent';
import type { SmsForm, SmsFormRecord } from '@ai/core/sms-consent';
import { getDb } from '../db/client';
import { ai101Waitlist, smsFormConsents } from '../db/schema';
import { formConfirmation, requestConfirmation } from '../sms/messages';
import { clock, randomIds } from '../lib/clock';
import { SPRINT_ICS, SPRINT_ICS_PATH } from './ai101-calendar';
import { isLeadMagnetPage } from '@ai/core/lead-attribution';
import { NO_ATTRIBUTION, linkSignUp, signUpAttribution } from './lead-magnets';
import type { SignUpAttribution } from './lead-magnets';

/** The page's one URL. */
export const AI101_PATH = '/ai101';

/** The spec's redirects: "Redirect `/AI101`, `/ai-101`, and `/ai101/` to `/ai101`." */
export const AI101_ALIASES = ['/AI101', '/ai-101', '/ai101/'] as const;

/**
 * The short link to the waitlist (D-037), for the pitch at the end of the session: it lands on the
 * waitlist screen without the steps before it. With no `?src=` of its own it tags the sign-up
 * `waitlist`, so the pitch's sign-ups can be told from the rest; a link that carries one (the QR
 * code's `?src=waitlist-qr`) keeps it.
 */
export const WAITLIST_SHORT_PATHS = ['/waitlist', '/waitlist/'] as const;
export const WAITLIST_SHORT_SRC = 'waitlist';

/**
 * Where `/waitlist` sends a visitor: the page, its query (or `?src=waitlist`), and `#waitlist`, the
 * screen's own anchor, which the page opens on. A 302, not a 301: the QR code is printed, and the
 * screen it points at may move; a 301 would be cached by every phone that ever scanned it.
 */
export function waitlistLocation(rawUrl: string): string {
  const q = rawUrl.indexOf('?');
  const query = q < 0 || q === rawUrl.length - 1 ? `?src=${WAITLIST_SHORT_SRC}` : rawUrl.slice(q);
  return `${AI101_PATH}${query}#waitlist`;
}

export const WAITLIST_PATH = '/api/ai101/waitlist';

/**
 * The spec: "Tag every submission with source `expcon-2026-ai101`." A server constant, never read
 * from the request, so a client cannot file itself under a different event.
 */
export const WAITLIST_SOURCE = 'expcon-2026-ai101';

/** The waitlist's own limit, in place of § 9.4's global 100. See the header for the sizing. */
export const WAITLIST_RATE_MAX = 300;
export const WAITLIST_RATE_WINDOW = '1 minute';

/**
 * The largest waitlist body accepted, JSON or form.
 *
 * The form's own `maxlength`s are 80 + 254 + 24 + 120 characters (the phone's since D-034), and the
 * worst a browser can make of that is every character a three-byte UTF-8 sequence percent-encoded as
 * nine bytes: about 4.3 KiB with the field names and the SMS box's `on` (/retool's team size and
 * December box, D-046, add a few dozen bytes more). 8 KiB holds that with room, and keeps the one unauthenticated POST in the
 * API from being a way to buy the app-wide 1 MiB of parsing per request.
 */
export const WAITLIST_BODY_LIMIT = 8 * 1024;

/** The no-JS form's content type. Parsed by this file's scoped parser and by nothing else. */
export const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';

/** Where a no-JS form post lands. The page styles both fragments with `:target`. */
export const WAITLIST_JOINED_LOCATION = `${AI101_PATH}#waitlist-joined`;
export const WAITLIST_ERROR_LOCATION = `${AI101_PATH}#waitlist-error`;

/** One form that posts a sign-up. */
interface SignUpForm {
  path: string;
  /** Stored on the row; never read from the request. */
  source: string;
  joined: string;
  error: string;
  /**
   * The SMS box, when the page shows it (D-287): which form it is, for the consent's `source_form`, and the
   * page it is on, for its `source_url`. Null when it does not: such a form cannot record SMS consent.
   */
  sms: { form: SmsForm; page: string } | null;
  /**
   * Whether the page asks the team size (required) and shows the December box (D-046): /retool's
   * alone. A form that does not cannot record either, by `sms`'s rule.
   */
  team: boolean;
  /** For log lines. */
  label: string;
}

const SIGN_UP_FORMS: readonly SignUpForm[] = [
  {
    path: WAITLIST_PATH,
    source: WAITLIST_SOURCE,
    joined: WAITLIST_JOINED_LOCATION,
    error: WAITLIST_ERROR_LOCATION,
    sms: { form: SMS_FORMS.ai101Waitlist, page: AI101_PATH },
    team: false,
    label: 'ai101 waitlist',
  },
  // The cohort waitlist on the offer page (D-077): a team not on Follow Up Boss, or one that missed
  // the founding cohort, leaves a name and an address for cohort two. No SMS box on that form.
  {
    path: '/api/offer/waitlist',
    source: 'cohort-waitlist',
    joined: '/offer#waitlist-joined',
    error: '/offer#waitlist-error',
    sms: null,
    team: false,
    label: 'cohort waitlist',
  },
  // Each free guide's opt-in (D-038, D-039): the same table and the same rules as the waitlist, under
  // the guide's own `source` (so the GoHighLevel sync tags it as that guide, not the waitlist, and
  // one person may be on several), with no SMS box on its page, and landing back on that page.
  ...GUIDE_SLUGS.map((slug) => ({
    path: guideSignUpPath(slug),
    source: slug,
    joined: guideJoinedLocation(slug),
    error: guideErrorLocation(slug),
    sms: null,
    // The team-owner talk's page (D-046) is the only form that asks. See the header.
    team: slug === 'retool',
    label: slug,
  })),
];

/**
 * The 400 messages, verbatim from the page's own copy.
 *
 * The script shows `error` under the named field when the server refuses something the client-side
 * check let through, so these are user-facing and must read exactly as the page's own:
 * `apps/web/src/ai101/content.ts` holds `UI.errors.firstName` and `UI.errors.email`, and the
 * brokerage sentence is the build contract's; the team size's is /retool's own (D-046). The API cannot
 * import the web app's source, so this is
 * a second copy — pinned to literals in `test/ai101.test.ts` rather than to this constant, the same
 * arrangement `routes/join.ts` uses for its 409, so the two copies cannot drift together.
 */
export const WAITLIST_ERRORS = {
  firstName: 'Enter your first name.',
  email: 'Enter a valid email address.',
  phone: 'Enter a valid mobile number.',
  brokerage: 'Enter a brokerage name under 120 characters.',
  teamSize: 'Choose your team size.',
  // D-287: a ticked box (either one, D-288) from a page showing older words (`SMS_FIELD.stale`, /learn/account's own).
  smsConsent: 'This page is out of date. Reload it and try again.',
} as const;

/** An SMS box ticked with no number: refused against the phone field, in the page's words. */
export const WAITLIST_PHONE_FOR_TEXTS = 'Add your mobile number to get texts.';

export type WaitlistField = keyof typeof WAITLIST_ERRORS;

/**
 * Box 1's label, word for word: what a visitor who ticks it agreed to, stored on the waitlist row as the
 * proof carriers ask for. D-288: box 1 of the two every form shows (`SMS_OPTIN.program` from
 * @ai/core/sms-consent), which the page draws from the same constant, so the two cannot drift. Box 2's words
 * are recorded in `sms_form_consents` only.
 */
export const SMS_CONSENT_TEXT: string = SMS_OPTIN.program;

/**
 * The version of the Terms of Service and Privacy Policy a sign-up agrees to by joining: their
 * effective date. Change it when either page changes in substance.
 */
export const TERMS_VERSION = '2026-12-05';

/**
 * /retool's team-size choices (D-046), exactly as its `<select>` posts them: the only values the
 * field accepts, the only ones the table's CHECK (`ai101_waitlist_team_size` in db/schema.ts) lets
 * in, and the keys of the GoHighLevel sync's team tags (`TEAM_SIZE_TAGS` in integrations/ghl.ts).
 */
export const TEAM_SIZES = ['1-10', '11-25', '26-50', '51+'] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];

/** The sign-in screen's rule (`apps/web/src/routes/auth/SignIn.tsx`), so the product has one. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** `?src=` is an attribution tag (`qr` from the printed code), kept only as a short slug. */
const SRC = /^[a-z0-9_-]{1,32}$/i;

const FIRST_NAME_MAX = 80;
/** RFC 5321's practical ceiling for a forward-path, and the field's `maxlength`. */
const EMAIL_MAX = 254;
const BROKERAGE_MAX = 120;

/**
 * The body, before validation: every field optional, so a missing one is reported against its field
 * by `validateWaitlist` rather than as a shape error with no field to point at.
 *
 * NOT strict, unlike every schema in `schemas.ts`. Those describe a client and a server that ship
 * together, where an unknown key means drift and the loud answer helps. This one is also the target
 * of a plain HTML form, whose body is whatever the browser serialized — and a visitor whose
 * password manager or translation extension added an input to the form must still land on the list.
 * Unknown keys are dropped. `nullish` for the same reason: `null` for an empty optional field is a
 * reasonable thing for a client to send, and refusing it would be refusing a sign-up over a type.
 */
const text = z.string().nullish();
/**
 * A checkbox — the SMS box, or /retool's December box (D-046): `true` from the page's script, `"on"`
 * from a plain form post (a checkbox's value), absent when unticked. Anything else is a "no":
 * consent is never inferred, and neither is interest.
 */
const consent = z.union([z.boolean(), z.string()]).nullish();
const waitlistBody = z.object({
  firstName: text,
  email: text,
  phone: text,
  brokerage: text,
  smsConsent: consent,
  // D-288: box 2, offers and promotions.
  smsMarketing: consent,
  // D-287: the version of the boxes' words the page showed (`SMS_OPTIN.version`), sent with a ticked box.
  smsVersion: text,
  // /retool's two (D-046). Only a form with `team` keeps them; see the header.
  teamSize: text,
  decemberInterest: consent,
  website: text,
  src: text,
  // D-291: the browser's id and the link's tags, from the five free-skill pages' script (apps/web/src/guides/lead-visit.ts).
  vid: text,
  utmSource: text,
  utmMedium: text,
  utmCampaign: text,
  utmContent: text,
});

export type WaitlistInput = z.infer<typeof waitlistBody>;

/** A sign-up that passed, normalized and ready to insert. */
export interface WaitlistEntry {
  firstName: string;
  email: string;
  /** E.164, or null when none was given. */
  phone: string | null;
  brokerage: string | null;
  /** Box 1 (reminders and updates): true only when ticked WITH a valid number. */
  smsConsent: boolean;
  /** Box 2 (offers and promotions, D-288): true only when ticked WITH a valid number. */
  smsMarketing: boolean;
  /** One of `TEAM_SIZES` from a form that asks it (/retool, D-046); null from every other form. */
  teamSize: string | null;
  /** The December box (D-046): true only when ticked on a form that shows it. */
  decemberInterest: boolean;
  src: string | null;
}

/**
 * A US or international mobile number as E.164 ("+18605551234"), or null when it is not one. Ten
 * digits are a US number; anything else needs its country code. The page applies the same rule
 * (`normalizePhone` in `apps/web/src/ai101/main.ts`), so a number it let through is not refused here.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits[0] === '1') return `+${digits}`;
  return null;
}

/** Whether a box was ticked: `true`, or a form's `"on"` (or `"true"`). Nothing else. */
function ticked(value: boolean | string | null | undefined): boolean {
  if (value === true) return true;
  return typeof value === 'string' && ['on', 'true'].indexOf(value.trim().toLowerCase()) !== -1;
}

/** The longest phone the field takes (its `maxlength`): room for spaces, dashes and a country code. */
const PHONE_MAX = 24;

export type WaitlistVerdict =
  | { kind: 'valid'; entry: WaitlistEntry }
  | { kind: 'invalid'; field: WaitlistField; error: string }
  /** The honeypot was filled. Answered exactly as a success; nothing is stored. */
  | { kind: 'spam' };

/**
 * Normalize and check a sign-up. Pure, so the rules are unit-testable without a database.
 *
 * The honeypot is checked FIRST: a bot that filled it gets the success answer whether or not the
 * rest of what it typed is valid, because a 400 would tell it which field to fix. After that, the
 * first failing field in form order wins, which is the field the page focuses.
 *
 * Lengths are UTF-16 code units (`.length`), which is what the inputs' `maxlength` counts, so a
 * value the browser let through is never refused here for its length.
 *
 * `team` says the form asks the team size and shows the December box (D-046, /retool's): the size is
 * then required and must be one of `TEAM_SIZES`, checked straight after the address because that is
 * where the page puts it. Without `team`, neither is recorded, whatever `input` carries: the route
 * strips them already, and this does not trust that alone (the same arrangement as `isTextable`).
 */
export function validateWaitlist(input: WaitlistInput, options: { team?: boolean } = {}): WaitlistVerdict {
  const team = options.team === true;
  if ((input.website ?? '').trim() !== '') return { kind: 'spam' };

  const firstName = (input.firstName ?? '').trim();
  if (firstName === '' || firstName.length > FIRST_NAME_MAX) {
    return { kind: 'invalid', field: 'firstName', error: WAITLIST_ERRORS.firstName };
  }

  // Lower-cased so the unique (email, source) index means "the same person", not "the same
  // keystrokes" — `Pat@Example.com` from a laptop and `pat@example.com` from a phone are one row.
  const email = (input.email ?? '').trim().toLowerCase();
  if (email.length > EMAIL_MAX || !EMAIL.test(email)) {
    return { kind: 'invalid', field: 'email', error: WAITLIST_ERRORS.email };
  }

  // Required where it is asked, and only ever one of the four: a `<select>` posts nothing else, so
  // anything else is a client that is not the page, and it must not mint a CRM tag (D-046).
  const rawTeamSize = (input.teamSize ?? '').trim();
  const teamSize = TEAM_SIZES.find((size) => size === rawTeamSize) ?? null;
  if (team && teamSize === null) {
    return { kind: 'invalid', field: 'teamSize', error: WAITLIST_ERRORS.teamSize };
  }

  // Optional; when given it must be a real number. The SMS box needs one.
  const rawPhone = (input.phone ?? '').trim();
  const phone = rawPhone === '' ? null : rawPhone.length > PHONE_MAX ? null : normalizePhone(rawPhone);
  if (rawPhone !== '' && phone === null) {
    return { kind: 'invalid', field: 'phone', error: WAITLIST_ERRORS.phone };
  }
  const smsConsent = ticked(input.smsConsent);
  const smsMarketing = ticked(input.smsMarketing);
  if ((smsConsent || smsMarketing) && phone === null) {
    return { kind: 'invalid', field: 'phone', error: WAITLIST_PHONE_FOR_TEXTS };
  }
  // D-287: a ticked box counts only for the words on screen now. An unticked one needs no version.
  if ((smsConsent || smsMarketing) && (input.smsVersion ?? '').trim() !== SMS_OPTIN.version) {
    return { kind: 'invalid', field: 'smsConsent', error: WAITLIST_ERRORS.smsConsent };
  }

  const brokerage = (input.brokerage ?? '').trim();
  if (brokerage.length > BROKERAGE_MAX) {
    return { kind: 'invalid', field: 'brokerage', error: WAITLIST_ERRORS.brokerage };
  }

  // Never an error: attribution is the page's business, not the visitor's, and a mangled tag must
  // not cost a sign-up. Anything that is not a short slug is simply not recorded.
  const src = (input.src ?? '').trim();

  return {
    kind: 'valid',
    entry: {
      firstName,
      email,
      phone,
      brokerage: brokerage === '' ? null : brokerage,
      smsConsent,
      smsMarketing,
      teamSize: team ? teamSize : null,
      decemberInterest: team ? ticked(input.decemberInterest) : false,
      src: SRC.test(src) ? src : null,
    },
  };
}

// --- the page ------------------------------------------------------------------------------------

/** A strong ETag over the page's exact bytes. */
export function pageEtag(html: string): string {
  return `"${createHash('sha256').update(html, 'utf8').digest('base64url')}"`;
}

/**
 * Whether an `If-None-Match` header matches `etag`.
 *
 * RFC 9110 § 13.1.2: `If-None-Match` uses the WEAK comparison, so a `W/` prefix on either side is
 * ignored. That is not pedantry here — Railway's edge gzips this response, and a proxy that
 * compresses a body may weaken its strong validator on the way out (nginx does). A strict comparison
 * would then never match, and every revisit would download the whole page again.
 */
export function etagMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined || header.trim() === '') return false;
  const bare = etag.replace(/^W\//, '');
  return header.split(',').some((candidate) => {
    const tag = candidate.trim();
    return tag === '*' || tag.replace(/^W\//, '') === bare;
  });
}

/**
 * `/ai101` plus the request's own query string, exactly as it arrived.
 *
 * Kept verbatim rather than re-serialized so `?src=qr` survives the hop unchanged — the QR code
 * encodes `/ai101?src=qr`, but a visitor who types the slide's `/AI101` and anyone sharing a link
 * with their own tag must arrive with it intact. The target is always this path, so nothing in the
 * query can turn it into an off-site redirect.
 */
export function ai101Location(rawUrl: string): string {
  const q = rawUrl.indexOf('?');
  return q < 0 ? AI101_PATH : `${AI101_PATH}${rawUrl.slice(q)}`;
}

/**
 * `GET /ai101` and the three redirects. Registered in BOTH modes; see the header.
 *
 * `page` is the built HTML, or null before anyone has built it — in which case the route still
 * exists and answers the API's ordinary JSON 404, rather than falling through to the SPA's
 * `index.html` and rendering the portal's not-found screen at a conference attendee.
 */
export function registerAi101Page(app: FastifyInstance, page: string | null): void {
  // Computed once. The page cannot change while the process runs — `server.ts` read it at boot — so
  // a per-request hash would be work with only one possible answer.
  const etag = page === null ? null : pageEtag(page);

  app.get(AI101_PATH, { config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> => {
    if (page === null || etag === null) return reply.code(404).send({ error: 'Not found' });

    // `no-cache` is "revalidate every time", not "do not store": a revisit costs one conditional
    // request and a bodiless 304, and a corrected prompt is never stuck behind a stale copy.
    reply.header('cache-control', 'no-cache');
    reply.header('etag', etag);
    // Overrides helmet's `no-referrer` for this response only. See the header.
    reply.header('referrer-policy', 'same-origin');

    if (etagMatches(req.headers['if-none-match'], etag)) return reply.code(304).send();
    return reply.code(200).type('text/html; charset=utf-8').send(page);
  });

  for (const alias of AI101_ALIASES) {
    app.get(alias, { config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> =>
      reply.redirect(ai101Location(req.url), 301),
    );
  }

  // The short link to the waitlist screen (D-037). Exempt for the page's reason: the whole room scans
  // the same QR code in the same minute.
  for (const path of WAITLIST_SHORT_PATHS) {
    app.get(path, { config: { rateLimit: false } }, async (req, reply): Promise<FastifyReply> =>
      reply.redirect(waitlistLocation(req.url), 302),
    );
  }

  // The sprint's calendar file (D-032), as a real `text/calendar` response so iOS offers "Add to
  // Calendar". Exempt from the global limit for the page's reason: a room behind one venue NAT may
  // tap it in the same minute. A constant string, so there is nothing to limit.
  app.get(SPRINT_ICS_PATH, { config: { rateLimit: false } }, async (_req, reply): Promise<FastifyReply> =>
    reply
      .code(200)
      .type('text/calendar; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(SPRINT_ICS),
  );
}

// --- the waitlist --------------------------------------------------------------------------------

/** Which of the two bodies this is, or null for anything else (answered 415). */
function bodyKind(contentType: string | undefined): 'json' | 'form' | null {
  if (isJsonContentType(contentType)) return 'json';
  if (contentType !== undefined && contentType.split(';')[0]!.trim().toLowerCase() === FORM_CONTENT_TYPE) return 'form';
  return null;
}

/**
 * Store one sign-up. A duplicate (email, source) is a no-op, and the answer is the same either way:
 * telling a visitor "you were already on the list" would tell anyone which addresses are.
 *
 * `randomIds`, not `newIds`. `newIds` switches to the deterministic generator under § 7.7's test
 * clock so that Gate 7's oracle can compare ids — and that generator hands EVERY request the same
 * first id, `wl<now>0`. Nothing compares these ids, and a pinned clock (the http-mode suites run
 * under one) would turn the second sign-up into a primary-key violation.
 */
async function insertSignUp(
  entry: WaitlistEntry,
  source: string,
  sms: { form: SmsForm; sourceUrl: string } | null,
  attribution: SignUpAttribution = NO_ATTRIBUTION,
): Promise<{ duplicate: boolean; smsForm: { id: number; record: SmsFormRecord } | null }> {
  const now = clock.now();
  // Box 2 has no column on the waitlist row: it is recorded in `sms_form_consents` below (D-288).
  const { smsMarketing, ...row } = entry;
  return getDb().transaction(async (tx) => {
    const inserted = await tx
      .insert(ai101Waitlist)
      .values({
        id: randomIds()('wl'),
        ...row,
        // The SMS proof, all of it or none of it (the table's CHECK refuses a "yes" without it).
        smsConsentAt: entry.smsConsent ? now : null,
        smsConsentText: entry.smsConsent ? SMS_CONSENT_TEXT : null,
        termsVersion: TERMS_VERSION,
        source,
        createdAt: now,
        // D-291: the first touch. A duplicate keeps the first row's, untouched.
        ...attribution,
      })
      // The pair the unique index is on, named rather than left bare: a bare `do nothing` would also
      // swallow a primary-key collision, which is a bug to hear about rather than a duplicate.
      .onConflictDoNothing({ target: [ai101Waitlist.email, ai101Waitlist.source] })
      .returning({ id: ai101Waitlist.id });
    // D-287, D-288: every submission of a form with the boxes is one row, whether or not this address was
    // already on the list: a ticked box is a new yes, and an unticked one counts toward the tick rate. A row
    // with a consent is copied by GoHighLevel's guarded loop (jobs/ghl-sms.ts).
    let smsForm: { id: number; record: SmsFormRecord } | null = null;
    if (sms !== null) {
      const boxes = { phone: entry.phone, program: entry.smsConsent, marketing: smsMarketing };
      const record = smsFormRecord(boxes, { now, sourceUrl: sms.sourceUrl, termsVersion: TERMS_VERSION }, sms.form);
      const [formRow] = await tx
        .insert(smsFormConsents)
        .values({ ...record, email: entry.email, name: entry.firstName })
        .returning({ id: smsFormConsents.id });
      smsForm = { id: formRow!.id, record };
    }
    return { duplicate: inserted.length === 0, smsForm };
  });
}

/**
 * The page a sign-up form is on, as origin and path (D-287): the origin the browser says it posted from
 * (`requireSameOrigin` has already refused any other), or else this request's own, and the form's page. A
 * form lives on exactly one page, so the path is known; the origin tells www from learn.
 */
export function signUpPage(req: Pick<FastifyRequest, 'headers' | 'protocol'>, page: string): string {
  const origin = typeof req.headers.origin === 'string' && req.headers.origin !== '' && req.headers.origin !== 'null' ? req.headers.origin : null;
  const own = `${req.protocol}://${req.headers.host ?? 'localhost'}`;
  for (const base of [origin, own]) {
    if (base === null) continue;
    try {
      const url = new URL(page, base);
      if (url.protocol === 'https:' || url.protocol === 'http:') return `${url.origin}${url.pathname}`;
    } catch {
      // A malformed Origin or Host: try the next.
    }
  }
  return page;
}

/**
 * `POST /api/ai101/waitlist`. Registered only when `BuildOptions.waitlist` is true; see the header.
 *
 * Async because the form parser lives in its own encapsulated plugin, and `build()` awaits the
 * registration so the route exists by the time `build()` returns — `test/authz.test.ts` reads the
 * router with `printRoutes()` straight after `build()`, without `ready()`.
 */
export async function registerAi101Waitlist(app: FastifyInstance): Promise<void> {
  await app.register(async (scope) => {
    // Scoped to this plugin, so it exists for this one route and every other route in the API still
    // has no form parser at all. See the header.
    scope.addContentTypeParser(
      FORM_CONTENT_TYPE,
      { parseAs: 'string', bodyLimit: WAITLIST_BODY_LIMIT },
      (_req: FastifyRequest, body: string | Buffer, done: (err: Error | null, body?: unknown) => void) => {
        // `URLSearchParams` decodes `+` and percent-escapes the way a browser's form encoder writes
        // them. A repeated key keeps its last value, which is the only one a single-input form sends.
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      },
    );

    // D-151: a free skill's sign-up also emails the person a sign-in link to its guided setup, at most
    // `AUTH_REQUEST_MAX` an hour per address, like any sign-in link. Past that the sign-up is still
    // stored and answered the same; only the email waits.
    const guideLinkPerEmail = scope.createRateLimit({
      max: AUTH_REQUEST_MAX,
      timeWindow: AUTH_REQUEST_WINDOW,
      keyGenerator: (req) => {
        const body = req.body as { email?: unknown } | undefined;
        return `guide-link:${typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''}`;
      },
    });

    for (const signUp of SIGN_UP_FORMS) {
      scope.post(
        signUp.path,
        {
          bodyLimit: WAITLIST_BODY_LIMIT,
          // Origin only, not `requireJsonSameOrigin`: this route takes a form post on purpose. An
          // absent Origin passes (curl, `app.inject`); a foreign one or `null` is 403.
          preHandler: requireSameOrigin,
          config: { rateLimit: { max: WAITLIST_RATE_MAX, timeWindow: WAITLIST_RATE_WINDOW } },
        },
        async (req, reply): Promise<FastifyReply> => {
          const kind = bodyKind(req.headers['content-type']);
          if (kind === null) {
            return reply.code(415).send({ error: `The waitlist takes ${JSON_CONTENT_TYPE} or ${FORM_CONTENT_TYPE}.` });
          }

          // The one place the two kinds answer differently: a form post always lands back on the page.
          const accepted = (): FastifyReply =>
            kind === 'form' ? reply.redirect(signUp.joined, 303) : reply.code(201).send({ ok: true });
          const refused = (field: WaitlistField, error: string): FastifyReply =>
            kind === 'form' ? reply.redirect(signUp.error, 303) : reply.code(400).send({ error, field });

          const parsed = waitlistBody.safeParse(req.body ?? {});
          // Only reachable as JSON — a form body is all strings by construction — and only by a
          // client that is not the page's own script, so there is no field to point at.
          if (!parsed.success) {
            return reply.code(400).send({
              error:
                'Expected a JSON body of { firstName, email, phone?, brokerage?, smsConsent?, smsMarketing?, smsVersion?, teamSize?, decemberInterest?, website?, src? }.',
            });
          }

          // A page with no SMS box cannot record SMS consent or a number, whatever the request says: the
          // stored consent would be words that visitor never saw (D-038). And by the same rule, a page
          // that does not ask the team size or show the December box cannot record either (D-046).
          const withSms = signUp.sms ? parsed.data : { ...parsed.data, phone: undefined, smsConsent: undefined, smsMarketing: undefined, smsVersion: undefined };
          const input = signUp.team ? withSms : { ...withSms, teamSize: undefined, decemberInterest: undefined };
          const verdict = validateWaitlist(input, { team: signUp.team });
          if (verdict.kind === 'spam') {
            req.log.info(`${signUp.label}: honeypot filled; answered as a success and stored nothing`);
            return accepted();
          }
          if (verdict.kind === 'invalid') return refused(verdict.field, verdict.error);

          try {
            const sms = signUp.sms ? { form: signUp.sms.form, sourceUrl: signUpPage(req, signUp.sms.page) } : null;
            // D-291: the five free skills' opt-ins carry their first touch (Revenue › Lead Magnets). Never GoHighLevel's.
            const leadMagnet = isLeadMagnetPage(signUp.source);
            const attribution = leadMagnet ? await signUpAttribution(getDb(), parsed.data, req) : NO_ATTRIBUTION;
            const { duplicate, smsForm } = await insertSignUp(verdict.entry, signUp.source, sms, attribution);
            // D-290: the opt-in confirmation for each box newly ticked, in the background; never awaited here.
            if (smsForm) requestConfirmation(formConfirmation(smsForm.id, smsForm.record), req.log);
            if (leadMagnet) await linkSignUp(getDb(), verdict.entry.email, clock.now());
            // Whether texts were agreed to, never the number itself. The team size and the December
            // box (D-046) are a bucket and a yes or no, which identify nobody.
            req.log.info(
              {
                src: verdict.entry.src,
                duplicate,
                sms: verdict.entry.smsConsent,
                smsMarketing: verdict.entry.smsMarketing,
                team: verdict.entry.teamSize,
                december: verdict.entry.decemberInterest,
              },
              `${signUp.label}: sign-up recorded`,
            );
          } catch (err: unknown) {
            // NOT rethrown to `app.ts`'s handler, which would log the error whole — and drizzle's
            // message carries every bound parameter, i.e. this visitor's email and name. See the
            // header. The Postgres code (on the driver error drizzle wraps) is enough to diagnose.
            const cause = (err as { cause?: { code?: unknown } }).cause;
            const code = (err as { code?: unknown }).code ?? cause?.code;
            req.log.error({ code: typeof code === 'string' ? code : undefined }, `${signUp.label}: insert failed`);
            return kind === 'form'
              ? reply.redirect(signUp.error, 303)
              : reply.code(500).send({ error: 'Something went wrong.' });
          }
          // D-151: a free skill's guided setup is in learn, behind a free account. The row just stored
          // lets this address have one, and the link it asked for makes it and lands on the guide.
          if (FREE_GUIDED_PAGES.includes(signUp.source)) {
            const linkLimit = await guideLinkPerEmail(req);
            if (linkLimit.isAllowed || !linkLimit.isExceeded) {
              const email = verdict.entry.email;
              const next = skillGuidePath(signUp.source);
              queueMailTask(`${signUp.label}: guide sign-in link`, () => issueSignInLink(email, next));
            } else {
              req.log.info(`${signUp.label}: guide link held back by its per-address limit`);
            }
          }
          return accepted();
        },
      );
    }
  });
}
