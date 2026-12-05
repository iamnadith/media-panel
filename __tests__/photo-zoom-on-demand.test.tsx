import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import Viewer from 'viewerjs';
import ZoomControls, { type ZoomControlsRef } from '@/components/image/ZoomControls';
import useMetaThemeColor from '@/utility/useMetaThemeColor';

jest.mock('viewerjs', () => jest.fn());
jest.mock('../src/utility/useMetaThemeColor', () => jest.fn());

const show = jest.fn();
const destroy = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(Viewer).mockImplementation(() => ({ show, destroy }) as unknown as Viewer);
});

it('mounts a lazy photo without initializing Viewer and opens it on the first click', async () => {
  const onKeyboardCommandsChange = jest.fn();
  const { unmount } = render(<ZoomControls isEnabled {...{ onKeyboardCommandsChange }}>
    <img alt="Photo" src="/photo.jpg" loading="lazy" />
  </ZoomControls>);
  const photo = screen.getByAltText('Photo');

  expect(Viewer).not.toHaveBeenCalled();
  expect(useMetaThemeColor).not.toHaveBeenCalled();
  expect(photo.getAttribute('loading')).toBe('lazy');

  await act(async () => { fireEvent.click(photo); });

  expect(Viewer).toHaveBeenCalledTimes(1);
  expect(Viewer).toHaveBeenCalledWith(photo, expect.any(Object));
  expect(show).toHaveBeenCalledTimes(1);

  const options = jest.mocked(Viewer).mock.calls[0][1];
  act(() => options?.show?.(new CustomEvent('show')));
  expect(useMetaThemeColor).toHaveBeenCalledWith({ colorLight: '#000' });
  expect(onKeyboardCommandsChange).toHaveBeenLastCalledWith(false);
  act(() => options?.hidden?.(new CustomEvent('hidden')));
  expect(onKeyboardCommandsChange).toHaveBeenLastCalledWith(true);

  unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
});

it('uses the current photo when the explicit zoom control is opened', async () => {
  const controls = createRef<ZoomControlsRef>();
  const selectImageElement = (container: HTMLElement | null) =>
    container?.querySelector<HTMLImageElement>('img[data-zoomable]') ?? null;
  const { rerender } = render(<ZoomControls ref={controls} isEnabled {...{ selectImageElement }}>
    <img alt="Placeholder" src="/placeholder.jpg" />
  </ZoomControls>);

  fireEvent.click(screen.getByAltText('Placeholder'));
  controls.current?.open();
  expect(Viewer).not.toHaveBeenCalled();

  rerender(<ZoomControls ref={controls} isEnabled {...{ selectImageElement }}>
    <img alt="Photo" src="/photo.jpg" data-zoomable />
  </ZoomControls>);
  await act(async () => { controls.current?.open(); });
  controls.current?.open();

  expect(Viewer).toHaveBeenCalledTimes(1);
  expect(Viewer).toHaveBeenCalledWith(screen.getByAltText('Photo'), expect.any(Object));
  expect(show).toHaveBeenCalledTimes(2);
});
