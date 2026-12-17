// @ai/core — every rule the prototype encodes, ported from design-reference/lms-data.js.
// The web app and the API both import this, so the portal, the admin console and the backend
// cannot disagree. Pure functions only: no window, document or localStorage lives here.

export * from './types';
export * from './constants';
export * from './plan-prices';
export * from './icons';
export * from './time';
export * from './typed-time';
export * from './status';
export * from './sessions';
export * from './curriculum-week';
export * from './cards';
export * from './files';
export * from './session-calendar';
export * from './tiers';
export * from './seats';
export * from './learner-role';
export * from './seed';
export * from './can';
export * from './scope';
export * from './vtt';
export { MutationError } from './mutations';
export type { Ctx, Actor, Effect, Outcome } from './mutations';
export type { MutationName, MutationArgs } from './catalog';
export * from './provision';
export * from './console';
export * from './console-support';
export * from './console-masquerade';
export * from './staff-guard';
export * from './console-infra';
export * from './console-view';
export * from './console-incidents';
export * from './admin-build';
export * from './console-billing';
export * from './console-billing-actions';
export * from './console-revenue';
export * from './console-ops';
export * from './console-usage';
export * from './email-delivery';
export * from './console-health';
export * from './admin-actions';
export * from './course-rules';
export * from './course-actions';
export * from './cohort-run';
export * from './cohort-roster';
export * from './people';
export * from './cohort-actions';
export * from './cohort-page';
export * from './program';
export * from './cohort-selling';
export * from './release';
export * from './welcome';
export * from './week0-open';
// D-271: cohort observer emails.
export * from './email-observers';
export * from './console-staff';
export * from './build-audit';
export * from './uploads';
export * from './video';
// D-278: Learner Insights, Cohort › Insights.
export * from './learner-events';
export * from './module-access';
export * from './lms-tour';
export * from './module-version';
export * from './learner-email';
// D-293: in-app announcements. A draft is never delivered, and publishing does not send a message.
export * from './inapp-notices';
export * from './sms-reminders';
export * from './join-link';
