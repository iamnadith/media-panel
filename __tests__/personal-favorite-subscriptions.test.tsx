import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import usePersonalFavorite, { FavoriteSaveRecovery, usePersonalFavoriteIds } from '@/auth/usePersonalFavorite';
import { favoriteWriteKey, storeFavoriteWrite } from '@/auth/favorite-write-queue';
import { toastWarning } from '@/toast';

const mockMediaState = jest.fn(() => ({
  isUserSignedIn: true, userEmail: 'fixture@example.test' as string | undefined,
  favoritesPreloadEmail: undefined as string | undefined,
}));
jest.mock('../src/app/AppState', () => ({ useAppMediaState: () => mockMediaState() }));
jest.mock('../src/toast', () => ({ toastWarning: jest.fn() }));

it('starts one keepalive write instantly and shares the confirmed result across controls', async () => {
  let confirm!: (response: Response) => void;
  const write = jest.fn().mockReturnValueOnce(new Promise<Response>(resolve => { confirm = resolve; }));
  const read = jest.fn().mockResolvedValue({ ok: true, json: async () => [] } as Response);
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((url, options) =>
    options?.method === 'POST' ? write(url, options) : read());
  function Control({ label }: { label: string }) {
    const { isFavorite, isLoading, isReady, toggle } = usePersonalFavorite('media');
    return <button aria-label={label} aria-pressed={isFavorite} disabled={isLoading}
      data-ready={isReady}
      onClick={() => { void toggle(); }} />;
  }
  const view = render(<SWRConfig value={{ provider: () => new Map() }}>
    <Control label="heart" />
    <Control label="menu" />
  </SWRConfig>);
  try {
    const heart = screen.getByRole('button', { name: 'heart' }) as HTMLButtonElement;
    const menu = screen.getByRole('button', { name: 'menu' });
    await waitFor(() => expect(heart.dataset.ready).toBe('true'));
    fireEvent.click(heart);
    fireEvent.click(menu);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('/api/media/favorites', expect.objectContaining({
      keepalive: true,
      body: JSON.stringify({ mediaId: 'media', isFavorite: true }),
    }));
    expect(heart.getAttribute('aria-pressed')).toBe('true');
    expect(menu.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { confirm({ ok: true, json: async () => ({ isFavorite: true }) } as Response); });
    expect(heart.getAttribute('aria-pressed')).toBe('true');
    expect(menu.getAttribute('aria-pressed')).toBe('true');
    expect(read).toHaveBeenCalledTimes(1);

    write.mockRejectedValueOnce(new Error('network failed'));
    fireEvent.click(heart);
    await waitFor(() => expect(toastWarning).toHaveBeenCalledTimes(1));
    expect(heart.getAttribute('aria-pressed')).toBe('true');
  } finally {
    view.unmount();
    fetchMock.mockRestore();
    jest.mocked(toastWarning).mockClear();
    localStorage.removeItem(favoriteWriteKey('fixture@example.test', 'media'));
  }
});

it('starts an add without waiting for the initial favorites list', async () => {
  const send = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ isFavorite: true }) });
  const read = jest.fn().mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValue({ ok: true, json: async () => ['early'] });
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((url, options) =>
    options?.method === 'POST' ? send(url, options) : read());
  function Control() {
    const { isFavorite, isLoading, toggle } = usePersonalFavorite('early');
    return <button aria-label="early add" aria-pressed={isFavorite} disabled={isLoading}
      onClick={() => { void toggle(); }} />;
  }
  const view = render(<SWRConfig value={{ provider: () => new Map() }}><Control /></SWRConfig>);
  try {
    const button = screen.getByRole('button', { name: 'early add' });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    fireEvent.click(button);
    expect(send).toHaveBeenCalledWith('/api/media/favorites', expect.objectContaining({
      body: JSON.stringify({ mediaId: 'early', isFavorite: true }),
    }));
    expect(button.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  } finally {
    view.unmount();
    fetchMock.mockRestore();
    localStorage.removeItem(favoriteWriteKey('fixture@example.test', 'early'));
  }
});

it('retries a saved request after remount only for the account that owns it', async () => {
  const user = 'fixture@example.test';
  const key = favoriteWriteKey(user, 'queued');
  const other = favoriteWriteKey('other@example.test', 'private');
  const write = { token: 'fixture-write', mediaId: 'queued', isFavorite: true, createdAt: Date.now() };
  storeFavoriteWrite(key, write);
  storeFavoriteWrite(other, { ...write, mediaId: 'private' });
  const send = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValue({ ok: true, json: async () => ({ isFavorite: true }) } as Response);
  const view = render(<SWRConfig value={{ provider: () => new Map() }}><FavoriteSaveRecovery /></SWRConfig>);
  try {
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
    expect(localStorage.getItem(other)).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('/api/media/favorites', expect.objectContaining({
      keepalive: true,
      body: JSON.stringify({ mediaId: 'queued', isFavorite: true }),
    }));
  } finally {
    view.unmount();
    send.mockRestore();
    localStorage.removeItem(key);
    localStorage.removeItem(other);
  }
});

it('does not rerender a favorites reader for background refresh status alone', async () => {
  let finishRefresh!: (response: Response) => void;
  const refresh = new Promise<Response>(resolve => { finishRefresh = resolve; });
  const response = (ids: string[]) => ({ ok: true, json: async () => ids } as Response);
  const fetchIds = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(response(['one']))
    .mockReturnValueOnce(refresh);
  const rendered = jest.fn();
  let update!: () => Promise<string[] | undefined>;
  function Reader() {
    const { data, mutate } = usePersonalFavoriteIds();
    update = () => mutate();
    rendered();
    return <span>{data?.join(', ')}</span>;
  }
  const view = render(<SWRConfig value={{ provider: () => new Map() }}><Reader /></SWRConfig>);
  try {
    await screen.findByText('one');
    rendered.mockClear();
    let updated!: Promise<unknown>;
    act(() => { updated = update(); });
    await waitFor(() => expect(fetchIds).toHaveBeenCalledTimes(2));
    expect(rendered).not.toHaveBeenCalled();

    await act(async () => { finishRefresh(response(['one', 'two'])); await updated; });
    expect(screen.getByText('one, two')).toBeTruthy();
    expect(rendered).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    fetchIds.mockRestore();
  }
});

it('starts a returning account request early and reveals it only after auth matches', async () => {
  const email = 'fixture@example.test';
  mockMediaState.mockReturnValue({
    isUserSignedIn: false, userEmail: undefined, favoritesPreloadEmail: email,
  });
  const fetchIds = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValue({ ok: true, json: async () => ['saved'] } as Response);
  const cache = new Map();
  const config = { provider: () => cache };
  function Reader() {
    const { data } = usePersonalFavoriteIds();
    return <span>{data?.join(', ') ?? 'checking'}</span>;
  }
  const mount = () => <SWRConfig value={config}><Reader /></SWRConfig>;
  const view = render(mount());
  try {
    await waitFor(() => expect(fetchIds).toHaveBeenCalledWith('/api/media/favorites', {
      headers: { 'x-favorites-account': encodeURIComponent(email) },
    }));
    expect(screen.getByText('checking')).toBeTruthy();
    mockMediaState.mockReturnValue({
      isUserSignedIn: true, userEmail: email, favoritesPreloadEmail: undefined,
    });
    view.rerender(mount());
    await screen.findByText('saved');
    expect(fetchIds).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    mockMediaState.mockReset().mockReturnValue({
      isUserSignedIn: true, userEmail: email, favoritesPreloadEmail: undefined,
    });
    fetchIds.mockRestore();
  }
});
