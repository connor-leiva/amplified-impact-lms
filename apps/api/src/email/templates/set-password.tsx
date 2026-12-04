// "Set your password" (DECISIONS.md D-132): the email a checkout's new account gets in place of the
// owner invite, and what "Forgot password?" sends an account that has no password yet. One link,
// single use, 72 hours. It signs the person in once they choose a password.

import { Link } from '@react-email/components';
import type { CartId } from '@ai/core/offer';
import { EmailLayout, Para } from './layout';
import { renewalParagraphs } from './renewal';
import { absolute, setPasswordPath } from './links';

export interface SetPasswordEmailProps {
  subject: string;
  /** The `purpose:'set_password'` token, valid 72 hours. */
  token: string;
  appUrl?: string | null;
  /** A skill guide to open after the password is saved. Already checked. */
  next?: string | null;
  /** D-279: the cart a paid checkout bought, for its automatic-renewal terms. Absent: the email reads as before. */
  renewal?: CartId | null;
}

export function SetPasswordEmail({ subject, token, appUrl, next, renewal }: SetPasswordEmailProps) {
  const path = setPasswordPath(token) + (next ? `&next=${encodeURIComponent(next)}` : '');
  return (
    <EmailLayout subject={subject} cta={{ label: 'Set Your Password', href: absolute(path, appUrl) }}>
      <Para>Your Amplified Impact account is ready. Choose a password, and you’re signed in.</Para>
      <Para>This link works once and expires in 72 hours. Need a new one? Use Forgot Password on the sign-in page.</Para>
      {renewal ? <RenewalTerms cart={renewal} /> : null}
    </EmailLayout>
  );
}

/** D-279: the automatic-renewal terms and how to cancel, after the email's own lines (`renewal.ts`). */
function RenewalTerms({ cart }: { cart: CartId }) {
  const r = renewalParagraphs(cart);
  return (
    <>
      {r.paragraphs.map((p) => (
        <Para key={p}>{p}</Para>
      ))}
      <Para>
        {r.termsLead}
        <Link href={r.termsLink}>{r.termsLink.replace(/^https:\/\//, '')}</Link>
      </Para>
    </>
  );
}

