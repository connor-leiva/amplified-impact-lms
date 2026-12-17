// D-277: Attach Replay's Upload video. The mp4 goes up through the course upload (`uploadFile`: the presigned PUT, with
// its progress), its same-origin course file address fills the replay link, and Attach replay then sends that link and
// the highlights as before. The data hooks and the upload are mocked, as the Course settings and Vault tests mock them.
import { MemoryRouter, Route, Routes } from 'react-router';
import { act as rtlAct, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Db } from '@ai/core';
import { seedProduction } from '@ai/core/seed/curriculum';
import { ToasterProvider } from '../../../components/primitives/Toaster';
import type { UploadResult } from '../../../data/repository';
import type { Mock } from 'vitest';

type Upload = (file: File, onProgress: (fraction: number) => void, videoOnly?: boolean) => Promise<UploadResult>;

const NOW = Date.parse('2026-12-05T17:00:00Z');
const KEY = 'uploads/2026/12/0f4c2a1e-1111-4222-8333-444455556666.mp4';
const prod = (): Db => seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } });
const state: { db: Db; act: Mock; upload: Mock<Upload> } = { db: prod(), act: vi.fn(), upload: vi.fn<Upload>() };
vi.mock('../../../data/hooks', () => ({
  useDb: () => state.db,
  useAct: () => state.act,
  useMutate: () => async () => ({}),
  useNow: () => NOW,
  useViewer: () => ({ actor: { kind: 'staff', staffId: 'st_owner' }, role: 'admin' }),
  refusal: () => undefined,
}));
vi.mock('../../../data/files', () => ({ uploadFile: (...a: Parameters<Upload>) => state.upload(...a) }));
const { Component } = await import('./CohortSchedule');

function show() {
  state.db = prod();
  state.act = vi.fn(async () => ({}));
  render(
    <ToasterProvider>
      <MemoryRouter initialEntries={['/admin/cohort/dec26/schedule']}>
        <Routes>
          <Route path="/admin/cohort/:cohortId/schedule" element={<Component />} />
        </Routes>
      </MemoryRouter>
    </ToasterProvider>,
  );
  return userEvent.setup();
}

async function openAttach(user: ReturnType<typeof userEvent.setup>) {
  const s1 = state.db.sessions.find((s) => s.id === 'dec26-s1')!;
  const row = screen.getAllByRole('row').find((r) => r.textContent?.includes(s1.title))!;
  await user.click(within(row).getByRole('button', { name: 'More actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Attach replay' }));
  return { s1, dialog: screen.getByRole('dialog') };
}

const mp4 = () => new File([new Uint8Array(64)], 'week-1-build.mp4', { type: 'video/mp4' });

describe('Attach Replay › Upload video (D-277)', () => {
  it('uploads the mp4 with its progress, fills the replay link with its course file address, and attaches it', async () => {
    const user = show();
    let finish!: (r: UploadResult) => void;
    state.upload = vi.fn<Upload>((_file, onProgress) => {
      onProgress(0.42);
      return new Promise<UploadResult>((r) => {
        finish = r;
      });
    });
    const { s1, dialog } = await openAttach(user);
    const link = within(dialog).getByLabelText(`Replay link for ${s1.title}`);
    expect(link).toHaveValue('');

    await user.upload(within(dialog).getByLabelText('Upload video'), mp4());
    expect(state.upload).toHaveBeenCalledWith(expect.any(File), expect.any(Function), true);
    // While it goes: the bar and its words, Upload video and Attach replay both waiting.
    expect(within(dialog).getByRole('progressbar', { name: 'Upload progress' })).toHaveAttribute('aria-valuenow', '42');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Uploading 42%');
    expect(within(dialog).getByRole('button', { name: 'Upload video' })).toBeDisabled();

    await rtlAct(async () => finish({ ok: true, file: { key: KEY, name: 'week-1-build.mp4', size: 64, type: 'video/mp4' } }));
    const url = `${window.location.origin}/api/files/course/${KEY}`;
    expect(link).toHaveValue(url);
    expect(within(dialog).queryByRole('progressbar')).toBeNull();

    // The highlights and Attach replay are as they were.
    await user.type(within(dialog).getByLabelText('Highlights (one per line)'), 'Built the spend map');
    await user.click(within(dialog).getByRole('button', { name: 'Attach replay' }));
    expect(state.act).toHaveBeenCalledWith('attachReplay', { sessionId: 'dec26-s1', url, highlights: 'Built the spend map' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says a refused upload and leaves the link as it was', async () => {
    const user = show();
    state.upload = vi.fn<Upload>(async () => ({ ok: false, error: 'That video is over 2 GB.' }));
    const { s1, dialog } = await openAttach(user);
    const link = within(dialog).getByLabelText(`Replay link for ${s1.title}`);
    await user.type(link, 'https://us02web.zoom.us/rec/share/abc');
    await user.upload(within(dialog).getByLabelText('Upload video'), mp4());
    expect(within(dialog).getByRole('alert')).toHaveTextContent('That video is over 2 GB.');
    expect(link).toHaveValue('https://us02web.zoom.us/rec/share/abc');
    expect(state.act).not.toHaveBeenCalled();
  });
});
