import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Media } from '@/media';
import AdminMediaQuickEditModal from '@/admin/AdminMediaQuickEditModal';
import { getMediaQuickEditDataAction } from '@/media/actions';

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
jest.mock('../src/components/Modal', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../src/toast', () => ({ toastSuccess: jest.fn() }));
jest.mock('../src/media/actions', () => ({ getMediaQuickEditDataAction: jest.fn() }));
jest.mock('../src/media/form', () => ({
  convertMediaToFormData: ({ id }: Media) => ({ id }),
}));
jest.mock('../src/media/form/MediaForm', () => ({
  __esModule: true,
  default: ({ photoAlbumTitles }: { photoAlbumTitles: string[] }) =>
    <output>{photoAlbumTitles.join(', ')}</output>,
}));

type EditorData = Awaited<ReturnType<typeof getMediaQuickEditDataAction>>;
const loadData = jest.mocked(getMediaQuickEditDataAction);
const data = (album: string): EditorData => ({
  photoAlbumTitles: [album], albums: [], uniqueTags: [], uniqueCategories: [],
  uniqueStudios: [], uniquePerformers: [], uniqueContentTypes: [],
});

it('keeps the new editor loading while an older media request finishes', async () => {
  let finishOld!: (result: EditorData) => void;
  let finishNew!: (result: EditorData) => void;
  loadData
    .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
    .mockReturnValueOnce(new Promise(resolve => { finishNew = resolve; }));
  const editor = (id: string) =>
    <AdminMediaQuickEditModal photo={{ id } as Media} onClose={jest.fn()} />;
  const view = render(editor('first'));
  expect(screen.getByText('Quick Edit')).toBeTruthy();
  expect(screen.getByText('Loading media details')).toBeTruthy();

  view.rerender(editor('second'));
  expect(loadData.mock.calls).toEqual([['first'], ['second']]);
  await act(async () => { finishOld(data('Old album')); });
  expect(screen.queryByText('Old album')).toBeNull();
  expect(screen.getByText('Loading media details')).toBeTruthy();
  await act(async () => { finishNew(data('Current album')); });
  expect(screen.getByText('Current album')).toBeTruthy();
});

it('retries loading the editor when the data request fails', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    loadData.mockReset()
      .mockRejectedValueOnce(new Error('Connection dropped'))
      .mockResolvedValueOnce(data('Recovered album'));
    render(<AdminMediaQuickEditModal photo={{ id: 'photo' } as Media}
      onClose={jest.fn()} />);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    expect(await screen.findByText('Recovered album')).toBeTruthy();
    expect(loadData.mock.calls).toEqual([['photo'], ['photo']]);
  } finally {
    error.mockRestore();
  }
});
