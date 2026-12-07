// D-225 (IMPLEMENTATION-SPEC.md §2.2): the v3 components are the package's, converted to TSX and nothing else. This
// renders the package's own JSX and the repo's TSX with the package's sample props and compares the HTML string. A
// renamed class, a moved element or a changed attribute fails here before any pixel test runs.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppShell as Pkg } from '@lms-v3-pkg/components/AppShell.jsx';
import { sampleShell } from '@lms-v3-pkg/sample-data.js';
import { AppShell } from './AppShell';

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const NOW = () => Date.parse('2026-11-20T21:18:00Z');

/** D-292: the account control moved from the top bar into the sidebar footer. Everything else is the package. */
function withoutAccount(markup: string): string {
  return markup
    .replace(/<button class="wk-btn wk-btn-ghost wk-btn-sm sh-acct"[\s\S]*?<\/button>/g, '')
    .replace(/<li><button class="sh-link sh-acct"[\s\S]*?<\/button><\/li>/g, '');
}

describe('AppShell is the package’s, converted and nothing else', () => {
  it.each(['s1', 's7', 's8', 'deployed'])('learner state %s', (state) => {
    const shell = sampleShell(state);
    for (const current of [undefined, 'schedule', 'week-0']) {
      const ours = html(<AppShell shell={shell} current={current} now={NOW}><p>page</p></AppShell>);
      const pkg = html(<Pkg shell={shell} current={current} now={NOW}><p>page</p></Pkg>);
      expect(withoutAccount(ours)).toBe(withoutAccount(pkg));
      expect(ours).toContain('sh-foot');
      expect(ours).toMatch(/sh-foot[\s\S]*sh-acct/);
      expect(ours).not.toMatch(/sh-top[\s\S]*sh-acct/);
    }
  });
  it.each(['soon', 'live', 'ended', 'nextday'])('clock %s, and the Schedule hiding the strip', (clock) => {
    const shell = sampleShell('s1', clock);
    expect(withoutAccount(html(<AppShell shell={shell} hideNext now={NOW}><p /></AppShell>))).toBe(withoutAccount(html(<Pkg shell={shell} hideNext now={NOW}><p /></Pkg>)));
    expect(withoutAccount(html(<AppShell shell={shell} defaultCollapsed now={NOW}><p /></AppShell>))).toBe(withoutAccount(html(<Pkg shell={shell} defaultCollapsed now={NOW}><p /></Pkg>)));
  });
});
