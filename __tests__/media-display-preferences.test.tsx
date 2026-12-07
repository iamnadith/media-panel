import { act, renderHook, waitFor } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import {
  getMediaDisplayPreferencesAction,
  setVideoPreviewPreferenceAction,
  setWideGridPreferenceAction,
} from '@/auth/actions';
import useMediaDisplayPreferences from '@/media/useMediaDisplayPreferences';

jest.mock('../src/auth/actions', () => ({
  getMediaDisplayPreferencesAction: jest.fn(),
  setVideoPreviewPreferenceAction: jest.fn(),
  setWideGridPreferenceAction: jest.fn(),
}));

const read = jest.mocked(getMediaDisplayPreferencesAction);
const saveGrid = jest.mocked(setWideGridPreferenceAction);
const savePreview = jest.mocked(setVideoPreviewPreferenceAction);
type Preferences = Awaited<ReturnType<typeof getMediaDisplayPreferencesAction>>;

beforeEach(() => {
  window.localStorage.clear();
  read.mockReset();
  saveGrid.mockClear().mockResolvedValue(undefined);
  savePreview.mockClear().mockResolvedValue(undefined);
});

it('loads both saved preferences once and only saves user edits', async () => {
  read.mockResolvedValue({ wideGridEnabled: true, videoPreviewMode: 'all' });
  const { result } = renderHook(() => useMediaDisplayPreferences('account'));
  await waitFor(() => expect(result.current.videoPreviewMode).toBe('all'));
  expect(result.current.isWideGrid).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
  expect(saveGrid).not.toHaveBeenCalled();
  expect(savePreview).not.toHaveBeenCalled();
  act(() => result.current.setVideoPreviewMode('off'));
  expect(savePreview).toHaveBeenCalledTimes(1);
  expect(savePreview).toHaveBeenCalledWith('off');
  expect(saveGrid).not.toHaveBeenCalled();
});

it('uses session preferences without an extra request and preserves edits after refresh', async () => {
  const { result, rerender } = renderHook(
    ({ preferences }) => useMediaDisplayPreferences('account', preferences),
    { initialProps: { preferences: { wideGridEnabled: true, videoPreviewMode: 'all' as const } } },
  );
  await waitFor(() => expect(result.current.videoPreviewMode).toBe('all'));
  expect(result.current.isWideGrid).toBe(true);
  expect(read).not.toHaveBeenCalled();
  act(() => result.current.setVideoPreviewMode('off'));
  rerender({ preferences: { wideGridEnabled: true, videoPreviewMode: 'all' } });
  expect(result.current.videoPreviewMode).toBe('off');
  expect(savePreview).toHaveBeenCalledTimes(1);
  expect(savePreview).toHaveBeenCalledWith('off');
});

it('preserves a local edit made while the preferences are loading', async () => {
  let receive!: (value: Preferences) => void;
  read.mockReturnValue(new Promise(resolve => { receive = resolve; }));
  const { result } = renderHook(() => useMediaDisplayPreferences('account'));
  act(() => result.current.setIsWideGrid(true));
  expect(saveGrid).not.toHaveBeenCalled();

  await act(async () => {
    receive({ wideGridEnabled: false, videoPreviewMode: 'all' });
  });
  expect(result.current.isWideGrid).toBe(true);
  expect(result.current.videoPreviewMode).toBe('all');
  expect(saveGrid).toHaveBeenCalledTimes(1);
  expect(saveGrid).toHaveBeenCalledWith(true);
  expect(savePreview).not.toHaveBeenCalled();
});

it('carries the local grid preference into an account with no saved width', async () => {
  window.localStorage.setItem('app:wide-grid', '1');
  read.mockResolvedValue({ wideGridEnabled: null, videoPreviewMode: 'smart' });
  const { result } = renderHook(() => useMediaDisplayPreferences('account'));
  await waitFor(() => expect(saveGrid).toHaveBeenCalledTimes(1));
  expect(saveGrid).toHaveBeenCalledWith(true);
  expect(result.current.isWideGrid).toBe(true);
  expect(savePreview).not.toHaveBeenCalled();
});

it('hydrates the original layout before applying stored display preferences', async () => {
  function Layout() {
    const { isWideGrid, videoPreviewMode } = useMediaDisplayPreferences();
    return <output>{isWideGrid ? 'wide' : 'square'} {videoPreviewMode}</output>;
  }
  const container = document.createElement('div');
  container.innerHTML = renderToString(<Layout />);
  const serverOutput = container.firstChild;
  expect(container.textContent).toBe('square smart');
  window.localStorage.setItem('app:wide-grid', '1');
  window.localStorage.setItem('app:video-preview-mode', 'off');
  const onRecoverableError = jest.fn();
  let root!: ReturnType<typeof hydrateRoot>;
  try {
    await act(async () => {
      root = hydrateRoot(container, <Layout />, { onRecoverableError });
    });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.firstChild).toBe(serverOutput);
    expect(container.textContent).toBe('wide off');
  } finally {
    await act(async () => { root?.unmount(); });
  }
});

it('ignores a response for the previous account after a session switch', async () => {
  let receive!: (value: Preferences) => void;
  read.mockReturnValueOnce(new Promise(resolve => { receive = resolve; }))
    .mockResolvedValueOnce({ wideGridEnabled: false, videoPreviewMode: 'off' });
  const { result, rerender } = renderHook(useMediaDisplayPreferences, {
    initialProps: 'first',
  });
  rerender('second');
  await waitFor(() => expect(result.current.videoPreviewMode).toBe('off'));
  await act(async () => {
    receive({ wideGridEnabled: true, videoPreviewMode: 'all' });
  });
  expect(result.current.isWideGrid).toBe(false);
  expect(result.current.videoPreviewMode).toBe('off');
  expect(saveGrid).not.toHaveBeenCalled();
  expect(savePreview).not.toHaveBeenCalled();
});
