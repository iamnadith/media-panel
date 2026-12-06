import { act, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { usePersonalFavoriteIds } from '@/auth/usePersonalFavorite';

jest.mock('../src/app/AppState', () => ({
  useAppMediaState: () => ({ isUserSignedIn: true, userEmail: 'fixture@example.test' }),
}));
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
