import { fireEvent, renderHook } from '@testing-library/react';
import useKeydownHandler from '@/utility/useKeydownHandler';

const mockKeyboardState = { shouldRespondToKeyboardCommands: true };
jest.mock('../src/app/AppState', () => ({ useAppState: () => mockKeyboardState }));

it('keeps one listener while the shortcut and callback change', () => {
  const add = jest.spyOn(window, 'addEventListener');
  const remove = jest.spyOn(window, 'removeEventListener');
  const first = jest.fn();
  const second = jest.fn();
  const view = renderHook(useKeydownHandler, {
    initialProps: { keys: ['q'], onKeyDown: first, enabled: true },
  });
  try {
    fireEvent.keyDown(window, { key: 'Q' });
    expect(first).toHaveBeenCalledTimes(1);
    view.rerender({ keys: ['n'], onKeyDown: second, enabled: true });
    fireEvent.keyDown(window, { key: 'q' });
    fireEvent.keyDown(window, { key: 'N' });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(add.mock.calls.filter(([event]) => event === 'keydown')).toHaveLength(1);
    expect(remove.mock.calls.filter(([event]) => event === 'keydown')).toHaveLength(0);

    view.rerender({ keys: ['n'], onKeyDown: second, enabled: false });
    expect(remove.mock.calls.filter(([event]) => event === 'keydown')).toHaveLength(1);
    fireEvent.keyDown(window, { key: 'n' });
    expect(second).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    add.mockRestore();
    remove.mockRestore();
  }
});

it('lets only the enabled editor respond among multiple media cards', () => {
  const open = jest.fn();
  const useEditors = () => {
    useKeydownHandler({ keys: ['q'], onKeyDown: () => open('feed card'), enabled: false });
    useKeydownHandler({ keys: ['q'], onKeyDown: () => open('detail'), enabled: true });
  };
  renderHook(useEditors);
  fireEvent.keyDown(window, { key: 'Q' });
  expect(open.mock.calls).toEqual([['detail']]);
});
