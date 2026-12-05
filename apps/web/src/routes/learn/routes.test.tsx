// D-286 (walkthrough 16): /learn/library and /learn/resources, the old names, go to the Skill Library and the Vault.
import { isValidElement } from 'react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { learnerRoutes } from './routes';

const children = learnerRoutes(true)[0]!.children ?? [];
const target = (path: string): unknown => {
  const el = children.find((r) => r.path === path)?.element;
  return isValidElement(el) ? (el as ReactElement<{ to: string }>).props.to : null;
};

describe('the old learner addresses (D-286)', () => {
  it('library goes to the Skill Library and resources to the Vault', () => {
    expect(target('library')).toBe('/learn/skills');
    expect(target('resources')).toBe('/learn/vault');
  });
  it('anything else still goes Home', () => {
    expect(target('*')).toBe('/learn');
  });
});
