import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { phaseNow, seed } from '@ai/core';

// D-286 (walkthrough 14): the owner's or staff's learner view has no learner: the Vault says so, never a blank page.

vi.mock('../../data/hooks', () => ({
  useDb: () => seed('live'),
  useViewer: () => ({ actor: { kind: 'staff', staffId: 'st_owner' }, role: 'owner' }),
  useNow: () => phaseNow('live'),
  useMutate: () => async () => ({}),
}));
const { default: Vault } = await import('./Vault');

describe('the Vault for a viewer who is not a learner (D-286)', () => {
  it('draws its heading and says the vault is for learners', () => {
    render(
      <MemoryRouter initialEntries={['/learn/vault']}>
        <Vault />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Resource & Compliance Vault' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('The vault is for learners.');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
