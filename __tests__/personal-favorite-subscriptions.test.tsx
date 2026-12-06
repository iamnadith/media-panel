import { act, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { usePersonalFavoriteIds } from '@/auth/usePersonalFavorite';

const mockMediaState = jest.fn(() => ({
  isUserSignedIn: true, userEmail: 'fixture@example.test' as string | undefined,
  favoritesPreloadEmail: undefined as string | undefined,
}));
jest.mock('../src/app/AppState', () => ({ useAppMediaState: () => mockMediaState() }));
jest.mock('../src/auth/actions', () => ({ setPersonalFavoriteAction: jest.fn() }));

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
