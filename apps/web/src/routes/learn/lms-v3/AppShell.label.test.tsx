import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { sampleShell } from '@lms-v3-pkg/sample-data.js';
import { AppShell } from './AppShell';
import type { Shell } from './AppShell';

// D-299, WCAG 2.5.3 (Label in Name): the account button's accessible name starts with the name and role it shows.
const NOW = () => Date.parse('2026-11-20T21:18:00Z');
const shellWith = (account: Partial<Shell['account']>): Shell => {
  const s = sampleShell('s1') as Shell;
  return { ...s, account: { ...s.account, aria: 'Your account', ...account } };
};

describe('the account button’s name (WCAG 2.5.3)', () => {
  it('is the name and role it shows, then "your account", with no aria-label to drift from them', () => {
    render(<AppShell shell={shellWith({ name: 'Jamie Ortiz', role: 'Agent', initials: 'JO' })} now={NOW}><p>page</p></AppShell>);
    const button = document.querySelector('.sh-acct')!;
    expect(button.hasAttribute('aria-label')).toBe(false);
    expect(screen.getByRole('button', { name: /^Jamie Ortiz\s*Agent\s*, your account$/ })).toBe(button);
  });

  it('leaves out a role it does not show', () => {
    render(<AppShell shell={shellWith({ name: 'Jamie Ortiz', role: undefined, initials: 'JO' })} now={NOW}><p>page</p></AppShell>);
    expect(screen.getByRole('button', { name: /^Jamie Ortiz\s*, your account$/ })).toBe(document.querySelector('.sh-acct'));
  });

  it('is the plain label when no name is shown', () => {
    render(<AppShell shell={shellWith({ name: '', role: undefined, initials: '' })} now={NOW}><p>page</p></AppShell>);
    expect(document.querySelector('.sh-acct')?.getAttribute('aria-label')).toBe('Your account');
    expect(screen.getByRole('button', { name: 'Your account' })).toBe(document.querySelector('.sh-acct'));
  });
});
