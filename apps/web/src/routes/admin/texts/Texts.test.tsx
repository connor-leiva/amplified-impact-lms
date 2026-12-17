// The morning and 15-minute templates use the session's short join link, and the page shows it with a copy button.
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Db } from '@ai/core';
import { seed, sessionJoinLink } from '@ai/core';
import { ToasterProvider } from '../../../components/primitives/Toaster';

const db: Db = seed('live');
vi.mock('../../../data/hooks', () => ({
  useDb: () => db,
  useViewer: () => ({ actor: { kind: 'staff', staffId: 'st1' }, role: 'admin' }),
}));

vi.stubEnv('VITE_DATA_SOURCE', 'fixture');
const { Component } = await import('./Texts');

function show() {
  render(
    <ToasterProvider>
      <MemoryRouter initialEntries={['/admin/cohort/dec26/texts']}>
        <Routes>
          <Route path="/admin/cohort/:cohortId/texts" element={<Component />} />
        </Routes>
      </MemoryRouter>
    </ToasterProvider>,
  );
}

describe('Cohort texts join link', () => {
  it('fills the morning and 15-minute texts with the short join link, and offers copy', async () => {
    show();
    const user = userEvent.setup();
    const session = db.sessions.filter((s) => s.cohortId === 'dec26').sort((a, b) => a.start - b.start || a.title.localeCompare(b.title))[0]!;
    const link = sessionJoinLink(session.id);
    expect(screen.getByText(link)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeVisible();
    expect(screen.getByText(/0 total, 0 learners/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Use Morning Text' }));
    const message = screen.getByLabelText('Message') as HTMLTextAreaElement;
    expect(message.value).toContain(link);
    expect(message.value).not.toContain('learn.amplifiedimpact.io/sessions');

    await user.click(screen.getByRole('button', { name: 'Use 15-Minute Text' }));
    expect(message.value).toContain(link);
    expect(message.value).not.toContain('learn.amplifiedimpact.io/sessions');
  });
});
