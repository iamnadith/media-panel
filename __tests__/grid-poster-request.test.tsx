import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import useGridPosterRequest from '@/media/useGridPosterRequest';

function Card({ id, top, immediate = false }: { id: string, top: number, immediate?: boolean }) {
  const tileRef = useRef<HTMLAnchorElement>(null);
  const allowed = useGridPosterRequest({ source: `/${id}`, tileRef, limited: true, nearby: true, immediate });
  return <a ref={tileRef} data-testid={id} data-top={top} data-requested={allowed} />;
}

it('warms posters in the current scroll direction and lets visible images start immediately', () => {
  jest.useFakeTimers();
  const scrollTop = jest.replaceProperty(window, 'scrollY', 0);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 100);
    });
  const view = render(<Card id="initial" top={window.innerHeight + 50} />);
  const nextFrame = () => act(() => jest.advanceTimersByTime(20));
  const cards = (prefix: string, above: number, below: number) => <>
    <Card key={`${prefix}-visible`} id={`${prefix}-visible`} top={10} immediate />
    {Array.from({ length: 12 }, (_, index) => (
      <Card key={`${prefix}-${index}`} id={`${prefix}-${index}`} top={index < 6 ? above : below} />
    ))}
  </>;
  const started = (prefix: string) => Array.from({ length: 12 }, (_, index) => index)
    .filter(index => view.getByTestId(`${prefix}-${index}`).dataset.requested === 'true');
  try {
    nextFrame();
    scrollTop.replaceValue(200);
    view.rerender(cards('down', -110, window.innerHeight + 100));
    expect(view.getByTestId('down-visible').dataset.requested).toBe('true');
    nextFrame();
    expect(started('down')).toEqual([6, 7, 8, 9, 10, 11]);

    scrollTop.replaceValue(100);
    view.rerender(cards('up', -200, window.innerHeight + 10));
    nextFrame();
    expect(started('up')).toEqual([0, 1, 2, 3, 4, 5]);

    act(() => jest.advanceTimersByTime(520));
    view.rerender(cards('still', -200, window.innerHeight + 10));
    nextFrame();
    expect(started('still')).toEqual([6, 7, 8, 9, 10, 11]);
  } finally {
    view.unmount();
    bounds.mockRestore();
    scrollTop.restore();
    jest.useRealTimers();
  }
});

it('skips stale work after a fling and starts cards near the new viewport', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 100);
    });
  const viewportBottom = window.innerHeight;
  const view = render(<Card key="old" id="old" top={viewportBottom + 100} />);
  try {
    // Layout moved before the preload observer delivered the old card's exit.
    view.rerender(<>
      <Card key="old" id="old" top={-2000} />
      <Card key="near" id="near" top={viewportBottom + 100} />
    </>);
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('old').dataset.requested).toBe('false');
    expect(view.getByTestId('near').dataset.requested).toBe('true');

    view.rerender(<>
      <Card key="old" id="old" top={25} immediate />
      <Card key="near" id="near" top={viewportBottom + 100} />
    </>);
    expect(view.getByTestId('old').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('pauses queued poster downloads while the tab is hidden', () => {
  jest.useFakeTimers();
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(() => new DOMRect(0, window.innerHeight + 100, 100, 100));
  const view = render(<Card id="queued" top={window.innerHeight + 100} />);
  try {
    hidden.mockReturnValue(true);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    act(() => jest.advanceTimersByTime(500));
    expect(view.getByTestId('queued').dataset.requested).toBe('false');

    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('queued').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    hidden.mockRestore();
    jest.useRealTimers();
  }
});
