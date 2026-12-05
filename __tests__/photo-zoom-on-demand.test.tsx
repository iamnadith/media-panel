import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import Viewer from 'viewerjs';
import ZoomControls, { type ZoomControlsRef } from '@/components/image/ZoomControls';

jest.mock('viewerjs', () => jest.fn());
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
jest.mock('../src/utility/useMetaThemeColor', () => jest.fn());

const show = jest.fn();
const destroy = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(Viewer).mockImplementation(() => ({ show, destroy }) as unknown as Viewer);
});

it('mounts a lazy photo without initializing Viewer and opens it on the first click', () => {
  const { unmount } = render(<ZoomControls isEnabled>
    <img alt="Photo" src="/photo.jpg" loading="lazy" />
  </ZoomControls>);
  const photo = screen.getByAltText('Photo');

  expect(Viewer).not.toHaveBeenCalled();
  expect(photo.getAttribute('loading')).toBe('lazy');

  fireEvent.click(photo);

  expect(Viewer).toHaveBeenCalledTimes(1);
  expect(Viewer).toHaveBeenCalledWith(photo, expect.any(Object));
  expect(show).toHaveBeenCalledTimes(1);

  unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
});

it('uses the current photo when the explicit zoom control is opened', () => {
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
  controls.current?.open();
  controls.current?.open();

  expect(Viewer).toHaveBeenCalledTimes(1);
  expect(Viewer).toHaveBeenCalledWith(screen.getByAltText('Photo'), expect.any(Object));
  expect(show).toHaveBeenCalledTimes(2);
});
