// What each of § 8.1's nine emails actually needs, as types and nothing else.
//
// ================================================================================================
// WHY THIS IS ITS OWN FILE, AND WHY IT IS HERE RATHER THAN IN `transport.ts`
// ================================================================================================
//
// `transport.ts`'s `EmailData<K>` used to be `SubjectData[K] & Record<string, unknown>`, and its
// own comment named that as "the one line to tighten" once the template payload types landed. They
// have landed — and tightening it means the transport has to NAME the per-template payload type,
// which means `transport.ts` and `templates/index.tsx` both need it.
//
// Putting it in `index.tsx` would make `transport.ts` import the module that imports the transport:
// a cycle. It would be a cycle of *types* only — `verbatimModuleSyntax` erases
// `import type`, so nothing would load at runtime — but it would also put the entire React Email
// renderer (`@react-email/render`, every component, `react`) on the far side of an import in a
// module whose decision 3 is precisely that it drags no renderer in with it. Putting it in
// `transport.ts` instead would make the transport the owner of every template's body fields, which
// `subjects.ts` and `index.tsx` both explicitly say it is not ("that larger type belongs with the
// templates").
//
// So the types live in a LEAF module under `templates/`: owned by the templates, importable by the
// transport, and importing nothing but `../subjects` (which imports nothing at all). There is no
// cycle in either direction and no runtime edge at all — this file emits no JavaScript.
//
// `index.tsx` re-exports both names, so every existing caller still imports them from
// `./templates`.

import type { SubjectData, TemplateName } from '../subjects';

/**
 * What each template's BODY needs, on top of what its subject needs (`SubjectData`).
 *
 * `appUrl` is optional everywhere: `links.appBase` falls back to `process.env.APP_URL`, which is
 * the variable phase 07 § 7.5 already names. A caller that knows the origin may override it.
 */
export interface BodyData {
  'sign-in': { token: string; next?: string | null; appUrl?: string | null };
  /** D-279: `renewal`, a paid checkout's cart id, adds its automatic-renewal terms. `next`, a skill guide to open after. */
  'set-password': { token: string; appUrl?: string | null; next?: string | null; renewal?: string | null };
  'reset-password': { token: string; appUrl?: string | null };
  'team-invite': { token: string; appUrl?: string | null };
  'staff-invite': { token: string; appUrl?: string | null };
  announcement: {
    body: string;
    action?: 'calendar' | 'sessions' | null;
    actionLabel?: string;
    appUrl?: string | null;
  };
  /** `start` is the session instant; `zone` is the RECIPIENT's saved `prefs.tz` (§ 8.1). */
  /**
   * D-250: `start` and `mins` give the time, in Mountain and Central (`sessionTimeMtCt`); `firstName` opens Connor's
   * note ("Hi Dana,"), and absent or empty it says "Hi,".
   */
  'session-24h': { start: number; mins?: number; firstName?: string; appUrl?: string | null };
  'session-1h': { start: number; mins?: number; firstName?: string; appUrl?: string | null };
  /**
   * The branded replay-ready email (`replay-ready-html.ts`). `n`, `title` and `label` (an office hour's "Week 2") name the
   * session; `employee` and `moduleId` its week module, for the card and the Watch Replay button; `week` the week for
   * "Keep Going in Week {n}" (absent: `n`); `cohortName` the cohort, for the eyebrow and the footer; `highlights` staff's
   * lines from Attach Replay (absent or empty: no Session Highlights). The four `officeHours*` fields are one office hour
   * in the same week still ahead at send, all or none; `officeHoursToday` says it is on the send's own day.
   */
  'replay-ready': {
    n: number;
    title: string;
    label?: string;
    employee: string;
    moduleId: string;
    week?: number;
    cohortName?: string;
    firstName?: string;
    highlights?: string[];
    officeHoursTitle?: string;
    officeHoursStart?: number;
    officeHoursMins?: number;
    officeHoursToday?: boolean;
    appUrl?: string | null;
  };
  'build-reminder': { moduleId: string; steps: number; total?: number; appUrl?: string | null };
  /** `before`: the day to review before. Absent: Thursday, the prototype's. The AI Accelerator's is its build day (D-110). */
  'weekly-digest': { appUrl?: string | null; before?: string | null };
  'skill-purchase': {
    sets: 'owner_ops' | 'agent' | 'both';
    firstName: string;
    next: string;
    token?: string | null;
    appUrl?: string | null;
  };
  /** D-247: `email` is the address they sign in with; `token` a `set_password` one (72 hours). */
  'learner-invite': { firstName: string; email: string; token: string; appUrl?: string | null };
  'learner-nudge': { firstName: string; appUrl?: string | null };

  /**
   * The cohort welcome, in the Week 0 Is Open email's design: Week 0's Due, title and step count, the first live build,
   * as instants and numbers from data (the email shows each time in MT and CT); whether Week 0's Due is behind this
   * owner (`week0DuePassed`, D-275: the late-buyer copy, which names no due date); whether the "How the LMS Works" tour
   * is live (D-252); the reader's first name; and, for an owner with no password and no Google account, a set-password
   * link. The subject reads `cohortName`, and so does the copy. No task count: the email names none (D-275).
   */
  'cohort-welcome': {
    firstName?: string;
    week0DueAt: number;
    week0DuePassed: boolean;
    week0Title: string;
    week0Steps: number;
    tour?: boolean;
    liveBuildAt: number;
    liveBuildMins: number;
    setPasswordUrl?: string | null;
    appUrl?: string | null;
  };
  /**
   * The Week 0 Is Open email: Week 0's Due and the first live build, as instants (the email shows each in MT and CT),
   * and the reader's first name (absent or empty: no name in the heading).
   */
  'week0-open': { firstName?: string; week0DueAt: number; liveBuildAt: number; liveBuildMins: number; appUrl?: string | null };
}

/**
 * The whole payload for one send: § 8.1's subject fields plus that template's body fields.
 *
 * This is the type `transport.ts`'s `EmailData<K>` now IS, which is what makes a payload that
 * carries only the subject fields a compile error at the call site rather than a `template render
 * threw: …` in the log and an email nobody receives. Phase 08's § 8.5 scheduler shipped three such
 * payloads past a green `tsc --noEmit` precisely because the transport accepted anything.
 *
 * WHY THE BODY HALF IS WRITTEN AS A MAPPED TYPE RATHER THAN A PLAIN `& BodyData[K]`. The two are
 * the same type — a homomorphic mapped type preserves every property and its optional modifier —
 * but they differ in one assignability rule that this seam depends on. TypeScript grants an
 * implicit index signature only to a RESOLVED object type, so with `K` still generic
 * `SubjectData[K] & BodyData[K]` is not assignable to `Record<string, unknown>`, and the
 * `TemplateRenderer` seam in `transport.ts` would stop accepting the templates module's own
 * non-generic `renderTemplate` — i.e. `setRenderer(renderTemplate)` would fail to compile in the
 * deferred Fastify app, which is exactly what `_rendererFits` in `./index.tsx` exists to catch.
 * Mapping the body half flattens it enough to earn that index signature, while leaving
 * `SubjectData[K]` intact as its own intersection member so `subjectFor(template, data)` still
 * typechecks inside `send`. Both halves of that are load-bearing; changing either one back breaks
 * a different call.
 */
export type EmailPayload<K extends TemplateName> = SubjectData[K] & {
  [F in keyof BodyData[K]]: BodyData[K][F];
};
