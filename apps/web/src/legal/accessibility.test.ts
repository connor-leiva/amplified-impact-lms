import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCESSIBILITY, ACCESSIBILITY_CONTACT_EMAIL, ACCESSIBILITY_DRAFT, ACCESSIBILITY_STATEMENT_DATE } from './accessibility';
import { renderLegal } from './render';
import { LEGAL_HTML } from './vite-plugin';

// D-299: /accessibility, the Accessibility Statement, rendered as /terms and /privacy are.
const page = () => {
  const { head, body } = renderLegal('accessibility');
  return new DOMParser().parseFromString(`<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`, 'text/html');
};
const text = (doc: Document) => (doc.body.textContent ?? '').replace(/\s+/g, ' ');

describe('/accessibility (D-299)', () => {
  it('is one of the legal pages the build fills, with its own shell', () => {
    expect(LEGAL_HTML).toContain('accessibility.html');
    expect(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../accessibility.html'), 'utf8')).toContain('<!--legal:body-->');
  });

  it('has one h1, a main, and a section per heading', () => {
    const doc = page();
    expect([...doc.querySelectorAll('h1')].map((h) => h.textContent)).toEqual(['Accessibility Statement']);
    expect(doc.querySelectorAll('main')).toHaveLength(1);
    expect([...doc.querySelectorAll('main section h2')].map((h) => h.textContent)).toEqual(ACCESSIBILITY.sections.map((s) => s.heading));
    expect(doc.title).toBe('Accessibility Statement | Amplified Impact');
  });

  it('targets WCAG 2.1 AA, and never claims full conformance', () => {
    const t = text(page());
    expect(t).toContain('WCAG) 2.1 at Level AA');
    expect(t).toContain('We test with automated tools on every release and are working toward full conformance.');
    for (const claim of ['fully conforms', 'fully compliant', 'fully conformant', 'conforms to WCAG', 'meets WCAG', 'is WCAG 2.1 AA compliant']) expect(t).not.toContain(claim);
    expect(t).not.toMatch(/overlay|widget/i);
  });

  it('lists the known limitations, how to report a problem, and the date', () => {
    const doc = page();
    expect(doc.querySelectorAll('#known-limitations li').length).toBeGreaterThanOrEqual(3);
    expect(doc.querySelector('#report-a-problem a')?.getAttribute('href')).toBe(`mailto:${ACCESSIBILITY_CONTACT_EMAIL}`);
    // The response time is a placeholder, marked for the reviewer.
    expect(doc.querySelector('#report-a-problem mark.placeholder')?.textContent).toMatch(/^\[response time/);
    expect(doc.querySelector('.meta time')?.getAttribute('datetime')).toBe(ACCESSIBILITY_STATEMENT_DATE.iso);
  });

  it('stays a noindex draft until the contact address is a real one', () => {
    expect(ACCESSIBILITY_DRAFT).toBe(ACCESSIBILITY_CONTACT_EMAIL.startsWith('TODO'));
    const doc = page();
    expect(!!doc.querySelector('meta[name="robots"][content="noindex"]')).toBe(ACCESSIBILITY_DRAFT);
    expect(!!doc.querySelector('.draft')).toBe(ACCESSIBILITY_DRAFT);
  });
});
