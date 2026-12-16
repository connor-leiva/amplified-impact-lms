// /accessibility: the Accessibility Statement (D-299, Connor's request for the a11y PR). A marketing-site legal page,
// rendered exactly as /terms and /privacy are (`render.ts`, `vite-plugin.ts`, `apps/web/accessibility.html`), with its
// words here rather than in `content.ts`.
//
// What it says, and why each line is careful:
//   - the target is WCAG 2.1 AA, and it does NOT claim full conformance: automated checks run on every release (the
//     axe e2e gate, `compliance/lib/a11y.ts`), and passing them is not the same as conforming;
//   - the known limitations are the ones the December 2026 audit left open (session-replay captions, the demo video's
//     burned-in captions, the brand palette's contrast pairs that need Connor's decision, D-010 and 1.4.11);
//   - how to report a problem, with a response time that is still a [placeholder];
//   - no overlay and no widget.
//
// Until `ACCESSIBILITY_CONTACT_EMAIL` is a real, monitored address the page renders as a draft: the draft note, and
// `noindex` so search engines leave it alone.

import type { Inline, LegalDoc } from './content';

export const ACCESSIBILITY_CONTACT_EMAIL = "TODO-accessibility-contact@example.com"; // TODO(Connor): set a real monitored address

/** When this statement was written, as a machine date and as the page shows it. */
export const ACCESSIBILITY_STATEMENT_DATE = { iso: '2026-12-16', label: 'December 16, 2026' } as const;

export const ACCESSIBILITY_PATH = '/accessibility';

/** The footer link every www page shares (`SITE.footer.legal`). */
export const ACCESSIBILITY_LINK = { label: 'Accessibility', href: ACCESSIBILITY_PATH } as const;

/** A draft until the contact address is a real one. */
export const ACCESSIBILITY_DRAFT: boolean = ACCESSIBILITY_CONTACT_EMAIL.startsWith('TODO');

const mail: Inline = { link: ACCESSIBILITY_CONTACT_EMAIL, href: `mailto:${ACCESSIBILITY_CONTACT_EMAIL}` };

/** The page. `path` is its own, so the legal pages' shared type is widened in `render.ts`, not edited. */
export const ACCESSIBILITY: Omit<LegalDoc, 'path'> & { path: typeof ACCESSIBILITY_PATH } = {
  path: ACCESSIBILITY_PATH,
  title: 'Accessibility Statement | Amplified Impact',
  description: 'How Amplified Impact works toward WCAG 2.1 AA, what still falls short, and how to tell us about a problem.',
  heading: 'Accessibility Statement',
  intro: [
    'We want everyone to be able to use amplifiedimpact.io and our learning platform at learn.amplifiedimpact.io, including people who use a screen reader, a keyboard, voice control, captions or zoom.',
  ],
  sections: [
    {
      id: 'our-goal',
      heading: 'Our Goal',
      blocks: [
        { p: 'We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.1 at Level AA on our website and in our learning platform.' },
      ],
    },
    {
      id: 'where-we-are',
      heading: 'Where We Are Today',
      blocks: [
        {
          p: 'We test with automated tools on every release and are working toward full conformance. Each release runs automated accessibility checks on the public pages and the learning platform, and a serious problem any check finds fails the build.',
        },
        { p: 'Automated tools find only some problems. Passing them does not mean a page is fully accessible, so we also fix problems as people tell us about them.' },
      ],
    },
    {
      id: 'known-limitations',
      heading: 'Known Limitations',
      blocks: [
        { p: 'These are the problems we know about and have not fixed yet:' },
        {
          ul: [
            'Replays of live sessions do not have captions yet.',
            'The demonstration video on our homepage has its captions burned into the picture, so they cannot be turned off, resized or restyled. A full transcript is under the video.',
            'Captions on lesson videos are off until you turn them on with the player’s CC button, and the player does not remember that choice yet.',
            'Some colours from our brand palette fall short of the contrast WCAG 2.1 AA asks for: the grey of locked items in the learning platform’s navigation, and the borders of some form fields. We are reviewing the palette.',
          ],
        },
      ],
    },
    {
      id: 'report-a-problem',
      heading: 'Tell Us About a Problem',
      blocks: [
        {
          p: [
            'If something on our website or in the learning platform is hard or impossible for you to use, email ',
            mail,
            '. Tell us the page’s address, what you were trying to do, and the device, browser and any assistive technology you use.',
          ],
        },
        { p: 'We will reply within [response time, for example 5 business days].' },
      ],
    },
    {
      id: 'about-this-statement',
      heading: 'About This Statement',
      blocks: [
        { p: `We wrote this statement on ${ACCESSIBILITY_STATEMENT_DATE.label}. We will update it as we fix the problems above.` },
      ],
    },
  ],
  draft: ACCESSIBILITY_DRAFT,
  version: ACCESSIBILITY_STATEMENT_DATE.iso,
  effective: ACCESSIBILITY_STATEMENT_DATE,
};
