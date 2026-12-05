import { act, render } from '@testing-library/react';
import DeferredCommandK from '@/cmdk/DeferredCommandK';
import { getCommandKDataAction } from '@/cmdk/actions';
import type { CommandKData } from '@/cmdk/data';

let mockIsOpen = false;
jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({ isCommandKOpen: mockIsOpen }),
}));
jest.mock('../src/cmdk/actions', () => ({ getCommandKDataAction: jest.fn() }));
jest.mock('../src/cmdk/CommandKClient', () => ({
  __esModule: true,
  default: ({ footer }: CommandKData) => <div data-testid="command-panel">{footer}</div>,
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockIsOpen = false;
  jest.mocked(getCommandKDataAction).mockReset();
});

afterEach(() => { jest.useRealTimers(); });

it('warms metadata after startup while the panel is closed', async () => {
  const load = jest.mocked(getCommandKDataAction);
  load.mockResolvedValue({ footer: 'Media count' } as CommandKData);
  const view = render(<DeferredCommandK />);

  expect(view.getByTestId('command-panel').textContent).toBe('');
  expect(load).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1200); });
  expect(load).toHaveBeenCalledTimes(1);
  expect(view.getByTestId('command-panel').textContent).toBe('Media count');
});

it('loads immediately on open and shares the pending request across toggles', async () => {
  let complete!: (data: CommandKData) => void;
  const load = jest.mocked(getCommandKDataAction);
  load.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const view = render(<DeferredCommandK />);

  expect(load).not.toHaveBeenCalled();
  mockIsOpen = true;
  view.rerender(<DeferredCommandK />);
  expect(load).toHaveBeenCalledTimes(1);
  mockIsOpen = false;
  view.rerender(<DeferredCommandK />);
  mockIsOpen = true;
  view.rerender(<DeferredCommandK />);
  await act(async () => {
    complete({ footer: 'Media count' } as CommandKData);
    jest.runOnlyPendingTimers();
  });

  expect(load).toHaveBeenCalledTimes(1);
  expect(view.getByTestId('command-panel').textContent).toBe('Media count');
});

it('keeps the search shell usable after a warmup fails and retries on open', async () => {
  const load = jest.mocked(getCommandKDataAction);
  load.mockRejectedValueOnce(new Error('Temporary database outage'))
    .mockResolvedValueOnce({ footer: 'Media count' } as CommandKData);
  const view = render(<DeferredCommandK />);
  await act(async () => { jest.advanceTimersByTime(1200); });
  expect(load).toHaveBeenCalledTimes(1);
  expect(view.getByTestId('command-panel').textContent).toBe('');
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(load).toHaveBeenCalledTimes(1);

  await act(async () => {
    mockIsOpen = true;
    view.rerender(<DeferredCommandK />);
  });
  expect(load).toHaveBeenCalledTimes(2);
  expect(view.getByTestId('command-panel').textContent).toBe('Media count');
});

it('does not start background metadata reads while hidden', async () => {
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const load = jest.mocked(getCommandKDataAction);
  load.mockResolvedValue({ footer: 'Media count' } as CommandKData);
  const view = render(<DeferredCommandK />);
  try {
    act(() => {
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersByTime(5000);
    });
    expect(load).not.toHaveBeenCalled();

    await act(async () => {
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersByTime(1200);
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('command-panel').textContent).toBe('Media count');
  } finally {
    view.unmount();
    hidden.mockRestore();
  }
});
