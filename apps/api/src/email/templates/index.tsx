// § 8.1's nine templates, and the renderer `transport.ts` describes as "the seam for
// apps/api/src/email/templates/".
//
// `transport.setRenderer` takes a `TemplateRenderer`:
//   `(template, data) => { subject, html }`
// and then uses the `html` from it while taking the subject from `SUBJECTS` itself, so the subject
// table stays the single source of truth for what reaches an inbox. `renderTemplate` below honours
// that by building its own subject from `SUBJECTS` too — the same call, not a copy of the strings —
// which is also what puts the exact subject into the `<title>`, the preheader and the H1
// (see `EmailLayout`).
//
// ------------------------------------------------------------------------------------------------
// WHY `elementFor` IS SYNCHRONOUS AND SEPARATE FROM THE RENDER
// ------------------------------------------------------------------------------------------------
// `render()` is async and streams, so component bodies run across microtask boundaries. Anything
// that depends on mutable module state — and `fmt`'s viewer zone is exactly that — must therefore
// be resolved BEFORE the render begins, or a concurrent render can change it mid-flight and a
// learner is told the wrong hour with nothing thrown. `elementFor` is that synchronous phase:
// it validates the payload, builds the subject, formats every instant, and hands back a finished
// element tree. D-250: the session reminders' time is `sessionTimeMtCt`, which reads no viewer zone at all.
//
// ------------------------------------------------------------------------------------------------
// WHY THE PAYLOAD IS READ FIELD BY FIELD INSTEAD OF CAST
// ------------------------------------------------------------------------------------------------
// `renderTemplate` is the UNTYPED door: `transport.send` hands it the payload as a
// `Record<string, unknown>` that has already crossed a generic boundary, so inside this module
// nothing is known about the body fields. The usual answer is a cast, which converts a mis-wired
// caller into `undefined` rendered into an inbox — "Finish your undefined", or a button whose href
// is the string "undefined".
//
// So each arm reads its fields through `str`/`num` below, which throw with the template name and
// the field name. `transport.send` catches that (`template render threw: …`), logs it and reports
// `{ok: false}` WITHOUT sending, which is the right outcome: an email nobody can act on is worse
// than a send that visibly failed.
//
// Static typing is the other half of that defence and not a substitute for it. `transport.ts`'s
// `EmailData<K>` is now `EmailPayload<K>` (see `./payload.ts`), so a call site that omits a body
// field does not compile — which is what the § 8.5 scheduler needed and did not have: three of its
// five payloads shipped past a green `tsc --noEmit` and would have thrown here, at send time, on a
// live cohort. The runtime reads stay, because a payload can also arrive from a database row or a
// JSON body, where no compiler was present. `renderEmail` is the typed door onto the same code.

import { render } from '@react-email/render';
import type { ReactElement } from 'react';
import { SUBJECTS, TEMPLATE_NAMES } from '../subjects';
import type { TemplateName } from '../subjects';
import type { RenderedEmail, TemplateRenderer } from '../transport';
import type { EmailPayload } from './payload';
import { AnnouncementEmail } from './announcement';
import type { EmailFooter } from './layout';
import { BuildReminderEmail } from './build-reminder';
import { replayReadyHtml, replayReadyText } from './replay-ready-html';
import type { ReplayReadyInput } from './replay-ready-html';
import { sessionReminderHtml, sessionReminderText } from './session-reminder-html';
import type { SessionReminderInput } from './session-reminder-html';
import { ResetPasswordEmail } from './reset-password';
import { SetPasswordEmail } from './set-password';
import { isCartId } from './renewal';
import { skillPurchaseHtml, skillPurchaseText, type SkillPurchaseHtmlInput } from './skill-purchase-html';
import { learnerInviteHtml, learnerInviteText, learnerNudgeHtml, learnerNudgeText } from './learner-emails-html';
import { SignInEmail } from './sign-in';
import { safeNext } from '@ai/core/landing';
import { sessionTimeMtCt } from '@ai/core';
import { StaffInviteEmail } from './staff-invite';
import { TeamInviteEmail } from './team-invite';
import { WeeklyDigestEmail } from './weekly-digest';
import { cohortWelcomeHtml, cohortWelcomeText } from './cohort-welcome-html';
import type { CohortWelcomeInput } from './cohort-welcome-html';
import { week0OpenHtml, week0OpenText } from './week0-open-html';
import type { Week0OpenInput } from './week0-open-html';

export { CONTENT_WIDTH, EmailLayout, Para } from './layout';
export { ROUTES, absolute, appBase, employeePath, invitePath, setPasswordPath, signInPath } from './links';

// `BodyData` and `EmailPayload` live in `./payload.ts` — a leaf module with no runtime imports — so
// that `transport.ts` can name the payload type without importing this module, and therefore
// without the React Email renderer. Re-exported here so every caller still has one import.
export type { BodyData, EmailPayload } from './payload';

// --- payload reading ---------------------------------------------------------------------------

const bad = (template: TemplateName, field: string, why: string): Error =>
  new Error(`email template ${template}: "${field}" ${why}`);

/** A required non-empty string. Whitespace-only is empty: it would render as a gap. */
function str(template: TemplateName, data: Record<string, unknown>, field: string): string {
  const v = data[field];
  if (typeof v !== 'string') throw bad(template, field, `must be a string, got ${typeof v}`);
  if (!v.trim()) throw bad(template, field, 'is empty');
  return v;
}

/** A required finite number. `NaN` is the realistic failure — a `Date.parse` of a bad instant. */
function num(template: TemplateName, data: Record<string, unknown>, field: string): number {
  const v = data[field];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw bad(template, field, `must be a finite number, got ${JSON.stringify(v)}`);
  }
  return v;
}

/** An optional string: absent, `null` and `''` all mean "not given". */
function optStr(data: Record<string, unknown>, field: string): string | undefined {
  const v = data[field];
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** An optional positive integer, for `build-reminder`'s `total`. */
function optCount(template: TemplateName, data: Record<string, unknown>, field: string): number | undefined {
  const v = data[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) {
    throw bad(template, field, `must be a positive integer, got ${JSON.stringify(v)}`);
  }
  return v;
}

/** An optional list of strings: absent or `null` is none; anything else must be strings, and blank ones are dropped. */
function strList(template: TemplateName, data: Record<string, unknown>, field: string): string[] {
  const v = data[field];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw bad(template, field, 'must be a list of strings');
  return (v as string[]).filter((x) => x.trim() !== '');
}

/**
 * `replay-ready`'s office hour: all four `officeHours*` fields, or none. `officeHoursStart` decides; with it the title
 * and the length are required, so a half-made box (a time with no name) throws rather than reaching an inbox.
 */
function officeHoursOf(template: TemplateName, data: Record<string, unknown>): ReplayReadyInput['officeHours'] {
  if (data.officeHoursStart === undefined || data.officeHoursStart === null) return null;
  return {
    title: str(template, data, 'officeHoursTitle'),
    start: num(template, data, 'officeHoursStart'),
    mins: num(template, data, 'officeHoursMins'),
    today: data.officeHoursToday === true,
  };
}

/**
 * D-279: the CAN-SPAM footer the transport adds to a non-transactional email (`unsubscribe.ts`): both fields or none.
 * Absent (a preview, a test that renders directly), the email renders as it did before D-279.
 */
function footerOf(data: Record<string, unknown>): EmailFooter | null {
  const unsubscribeUrl = optStr(data, 'unsubscribeUrl');
  const postalAddress = optStr(data, 'postalAddress');
  return unsubscribeUrl && postalAddress ? { unsubscribeUrl, postalAddress } : null;
}

// --- the registry ------------------------------------------------------------------------------

/** What `elementFor` resolves to: the subject § 8.1 specifies, and the tree that renders it. */
export interface PreparedEmail {
  subject: string;
  element: ReactElement;
  /**
   * Set only for skill-purchase, D-247's learner-invite and learner-nudge, the session reminders, replay-ready, week0-open and the cohort welcome. That note is Connor's HTML, which React Email would wrap and
   * restyle, so `renderTemplate` sends this string instead of rendering `element`.
   */
  html?: string;
  /** The plain-text alternative, sent with the HTML when Resend is the transport. */
  text?: string;
}

/**
 * The synchronous half of a render: validate, build the subject, format instants, choose a
 * component. One arm per row of § 8.1's table.
 *
 * A `switch` over a `TemplateName` union rather than a lookup object, because each arm needs
 * different fields and a different subject builder; the union makes a missing arm a typecheck
 * failure at the `never` below, and `TEMPLATE_NAMES` is swept in the tests so a tenth template
 * cannot be added without an arm.
 */
export function elementFor(template: TemplateName, data: Record<string, unknown>): PreparedEmail {
  const appUrl = optStr(data, 'appUrl');

  switch (template) {
    case 'sign-in': {
      const token = str(template, data, 'token');
      const subject = SUBJECTS['sign-in']({});
      // D-151: a guided setup to land on, checked once more here (only `/skill-library/<page>`).
      const next = safeNext(optStr(data, 'next'));
      return { subject, element: <SignInEmail subject={subject} token={token} next={next} appUrl={appUrl} /> };
    }

    case 'set-password': {
      const token = str(template, data, 'token');
      const subject = SUBJECTS['set-password']({});
      // D-279: a paid checkout's cart, for the automatic-renewal terms. Anything else is ignored.
      const renewal = isCartId(data.renewal) ? data.renewal : null;
      return { subject, element: <SetPasswordEmail subject={subject} token={token} appUrl={appUrl} next={safeNext(optStr(data, 'next'))} renewal={renewal} /> };
    }

    case 'reset-password': {
      const token = str(template, data, 'token');
      const subject = SUBJECTS['reset-password']({});
      return { subject, element: <ResetPasswordEmail subject={subject} token={token} appUrl={appUrl} /> };
    }

    case 'team-invite': {
      const inviter = str(template, data, 'inviter');
      const team = str(template, data, 'team');
      const token = str(template, data, 'token');
      const subject = SUBJECTS['team-invite']({ inviter, team });
      return {
        subject,
        element: <TeamInviteEmail subject={subject} token={token} appUrl={appUrl} />,
      };
    }

    case 'staff-invite': {
      const token = str(template, data, 'token');
      const subject = SUBJECTS['staff-invite']({});
      return {
        subject,
        element: <StaffInviteEmail subject={subject} token={token} appUrl={appUrl} />,
      };
    }

    case 'announcement': {
      // § 8.1: the subject IS the title. `sendAnnouncement` requires both title and body.
      const title = str(template, data, 'title');
      const body = str(template, data, 'body');
      const rawAction = data['action'];
      const action = rawAction === 'calendar' || rawAction === 'sessions' ? rawAction : null;
      const subject = SUBJECTS.announcement({ title });
      return {
        subject,
        element: (
          <AnnouncementEmail
            subject={subject}
            body={body}
            action={action}
            actionLabel={optStr(data, 'actionLabel') ?? ''}
            appUrl={appUrl}
            footer={footerOf(data)}
          />
        ),
      };
    }

    // D-250: the learner emails' design, as a note from Connor (the HTML string, as `skill-purchase` sends it). The
    // time is Mountain Time first and Central Time after it, from the session's instant (`sessionTimeMtCt`).
    case 'session-24h':
    case 'session-1h': {
      const n = num(template, data, 'n');
      const title = str(template, data, 'title');
      const label = optStr(data, 'label');
      const start = num(template, data, 'start');
      const mins = typeof data.mins === 'number' ? data.mins : undefined;
      const subject = SUBJECTS[template]({ n, title, start, ...(label ? { label } : {}), ...(mins !== undefined ? { mins } : {}) });
      const input: SessionReminderInput = {
        label: label ?? `Session ${n}`,
        title,
        when: sessionTimeMtCt(start, mins),
        firstName: optStr(data, 'firstName') ?? '',
        appUrl,
      };
      return { subject, element: <span />, html: sessionReminderHtml(template, input), text: sessionReminderText(template, input) };
    }

    // The learner emails' branded design (the HTML string, as `cohort-welcome` sends it). The office hour's time is
    // Mountain Time first and Central Time after it, from its instant; whether it is today is the job's to say.
    case 'replay-ready': {
      const week = data.week === undefined || data.week === null ? undefined : num(template, data, 'week');
      const input: ReplayReadyInput = {
        n: num(template, data, 'n'),
        title: str(template, data, 'title'),
        employee: str(template, data, 'employee'),
        moduleId: str(template, data, 'moduleId'),
        firstName: optStr(data, 'firstName') ?? '',
        highlights: strList(template, data, 'highlights'),
        officeHours: officeHoursOf(template, data),
        appUrl,
        ...(optStr(data, 'label') ? { label: optStr(data, 'label')! } : {}),
        ...(optStr(data, 'cohortName') ? { cohortName: optStr(data, 'cohortName')! } : {}),
        ...(week !== undefined ? { week } : {}),
      };
      return { subject: SUBJECTS['replay-ready']({}), element: <span />, html: replayReadyHtml(input), text: replayReadyText(input) };
    }

    case 'build-reminder': {
      const employee = str(template, data, 'employee');
      const moduleId = str(template, data, 'moduleId');
      // Zero verified steps is the commonest case this email exists for, so `steps` is read with
      // `num` (which accepts 0) and never with a truthiness check.
      const steps = num(template, data, 'steps');
      const subject = SUBJECTS['build-reminder']({ employee });
      return {
        subject,
        element: (
          <BuildReminderEmail
            subject={subject}
            moduleId={moduleId}
            steps={steps}
            total={optCount(template, data, 'total')}
            appUrl={appUrl}
          />
        ),
      };
    }

    case 'weekly-digest': {
      const subject = SUBJECTS['weekly-digest']({});
      // R-5 Phase 4 (D-261): `before: null` is a cohort that meets no more, whose digest names no day.
      return { subject, element: <WeeklyDigestEmail subject={subject} appUrl={appUrl} before={data.before === null ? null : optStr(data, 'before')} footer={footerOf(data)} /> };
    }

    case 'skill-purchase': {
      const skillName = str(template, data, 'skillName');
      const variant = str(template, data, 'variant');
      if (variant !== 'new' && variant !== 'ready') throw bad(template, 'variant', 'must be new or ready');
      const sets = str(template, data, 'sets');
      if (sets !== 'owner_ops' && sets !== 'agent' && sets !== 'both') throw bad(template, 'sets', 'must be a skill set');
      const next = safeNext(str(template, data, 'next'));
      if (!next) throw bad(template, 'next', 'must be a skill guide');
      const subject = SUBJECTS['skill-purchase']({ skillName, variant });
      const input: SkillPurchaseHtmlInput = {
        variant,
        skillName,
        sets,
        firstName: optStr(data, 'firstName') ?? '',
        next,
        token: optStr(data, 'token'),
        appUrl,
      };
      // `element` is unused. The inbox gets `html`, which is the document Connor sent.
      return {
        subject,
        element: <span />,
        html: skillPurchaseHtml(input),
        text: skillPurchaseText(input),
      };
    }

    // D-247 (H-9): the purchase email's design, as `skill-purchase` sends it (the HTML string, not `element`).
    case 'learner-invite': {
      const input = { firstName: optStr(data, 'firstName') ?? '', email: str(template, data, 'email'), token: str(template, data, 'token'), appUrl };
      return { subject: SUBJECTS['learner-invite']({}), element: <span />, html: learnerInviteHtml(input), text: learnerInviteText(input) };
    }

    case 'learner-nudge': {
      const input = { firstName: optStr(data, 'firstName') ?? '', appUrl };
      return { subject: SUBJECTS['learner-nudge']({}), element: <span />, html: learnerNudgeHtml(input), text: learnerNudgeText(input) };
    }

    // The Week 0 Is Open email's design (the HTML string, as `week0-open` sends it). Every time is MT first and CT after
    // it, from its instant; Week 0's title and step count are the stored course's. `week0DuePassed` picks the late-buyer
    // copy (D-275); anything but `true` keeps the copy that names the due date.
    case 'cohort-welcome': {
      const cohortName = str(template, data, 'cohortName');
      const setPasswordUrl = optStr(data, 'setPasswordUrl');
      if (setPasswordUrl !== undefined && !setPasswordUrl.startsWith('http')) throw bad(template, 'setPasswordUrl', 'must be an absolute URL');
      const input: CohortWelcomeInput = {
        cohortName,
        firstName: optStr(data, 'firstName') ?? '',
        week0DueAt: num(template, data, 'week0DueAt'),
        week0DuePassed: data.week0DuePassed === true,
        week0Title: str(template, data, 'week0Title'),
        week0Steps: num(template, data, 'week0Steps'),
        tour: data.tour === true,
        liveBuildAt: num(template, data, 'liveBuildAt'),
        liveBuildMins: num(template, data, 'liveBuildMins'),
        setPasswordUrl: setPasswordUrl ?? null,
        appUrl,
      };
      return { subject: SUBJECTS['cohort-welcome']({ cohortName }), element: <span />, html: cohortWelcomeHtml(input), text: cohortWelcomeText(input) };
    }

    // Connor's v2 design, in the learner emails' parts (the HTML string, as `skill-purchase` sends it). Each time is
    // Mountain Time first and Central Time after it, from its instant.
    case 'week0-open': {
      const input: Week0OpenInput = {
        firstName: optStr(data, 'firstName') ?? '',
        week0DueAt: num(template, data, 'week0DueAt'),
        liveBuildAt: num(template, data, 'liveBuildAt'),
        liveBuildMins: num(template, data, 'liveBuildMins'),
        appUrl,
        // R-5 Phase 4 (D-261): the cohort the email names, when it isn't December.
        ...(optStr(data, 'cohortName') ? { cohortName: optStr(data, 'cohortName')! } : {}),
        // R-5 Phase 5 (D-262): a cohort that is not founding.
        ...(data.founding === false ? { founding: false as const } : {}),
      };
      return {
        subject: SUBJECTS['week0-open'](input.cohortName ? { cohortName: input.cohortName } : {}),
        element: <span />,
        html: week0OpenHtml(input),
        text: week0OpenText(input),
      };
    }

    default: {
      // Unreachable while every `TemplateName` has an arm; this is the line that fails to compile
      // if a tenth name is added to § 8.1's table without a template.
      const exhaustive: never = template;
      throw new Error(`email template ${String(exhaustive)}: no template is registered`);
    }
  }
}

/**
 * The `TemplateRenderer` for `transport.setRenderer`.
 *
 * Non-generic on purpose — `transport.ts` records that a
 * `(template: TemplateName, data: Record<string, unknown>) => Promise<RenderedEmail>` is assignable
 * to the generic seam — so the validation above can do the narrowing that a generic signature would
 * only promise.
 */
export const renderTemplate = async (template: TemplateName, data: Record<string, unknown>): Promise<RenderedEmail> => {
  const prepared = elementFor(template, data);
  if (prepared.html) return { subject: prepared.subject, html: prepared.html, text: prepared.text };
  return { subject: prepared.subject, html: await render(prepared.element) };
};

/** `renderTemplate` with the payload typed per template. What the deferred routes and jobs call. */
export function renderEmail<K extends TemplateName>(template: K, data: EmailPayload<K>): Promise<RenderedEmail> {
  return renderTemplate(template, data as Record<string, unknown>);
}

/**
 * Compile-time proof that `renderTemplate` really is assignable to `transport.TemplateRenderer`.
 *
 * It costs one unused module-level binding, which is cheaper than the alternative: the only other
 * place the two sides meet is the `setRenderer(renderTemplate)` call at startup, and that lives in
 * the deferred Fastify app. Without this line a change to either signature would compile cleanly
 * today and fail whenever that app is finally written. `satisfies` would not do the job —
 * `TemplateRenderer` is a generic signature, and it is the assignment that instantiates it.
 */
const _rendererFits: TemplateRenderer = renderTemplate;
void _rendererFits;

/** Every name § 8.1's table defines, re-exported so a caller needs one import. */
export { TEMPLATE_NAMES };
export type { TemplateName, RenderedEmail };
