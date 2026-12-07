import { act, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import useGridPosterRequest from '@/media/useGridPosterRequest';

function Card({ id, top, immediate = false, nearby = true, visible = false, pauseBackground = false,
  initiallyRequested = false }: {
  id: string, top: number, immediate?: boolean, nearby?: boolean, visible?: boolean,
  pauseBackground?: boolean, initiallyRequested?: boolean
}) {
  const tileRef = useRef<HTMLAnchorElement>(null);
  const { canRequestPoster, prioritizePoster, onPosterSettled, onPosterError } = useGridPosterRequest({
    source: `/${id}`, tileRef, limited: true, nearby, immediate, visible, pauseBackground, initiallyRequested,
  });
  return <a ref={tileRef} data-testid={id} data-top={top} data-requested={canRequestPoster}
    data-priority={prioritizePoster ? 'high' : 'low'} onClick={onPosterSettled}>
    <img alt="" onError={onPosterError} />
  </a>;
}

it('shares one set of poster queue listeners across a mounted batch', () => {
  const add = jest.spyOn(window, 'addEventListener');
  const remove = jest.spyOn(window, 'removeEventListener');
  const cards = Array.from({ length: 24 }, (_, index) => (
    <Card key={index} id={String(index)} top={window.innerHeight + index * 100} />
  ));
  const countScroll = (calls: Array<[string, ...unknown[]]>) =>
    calls.filter(([type]) => type === 'scroll').length;
  const view = render(<>{cards}</>);
  try {
    expect(countScroll(add.mock.calls)).toBe(1);
    view.rerender(<></>);
    expect(countScroll(remove.mock.calls)).toBe(1);

    view.rerender(<>{cards}</>);
    expect(countScroll(add.mock.calls)).toBe(2);
  } finally {
    view.unmount();
    remove.mockRestore();
    add.mockRestore();
  }
});

it('releases an unfinished visible request after leaving the preload area and keeps settled posters', () => {
  const cards = (immediate: boolean, nearby: boolean) => <>
    <Card id="unfinished" top={10} {...{ immediate, nearby }} />
    <Card id="settled" top={20} {...{ immediate, nearby }} />
  </>;
  const view = render(cards(true, true));
  const unfinished = view.getByTestId('unfinished');
  const settled = view.getByTestId('settled');
  fireEvent.click(settled);

  view.rerender(cards(false, true));
  expect(unfinished.dataset.requested).toBe('true');
  view.rerender(cards(false, false));
  expect(unfinished.dataset.requested).toBe('false');
  expect(settled.dataset.requested).toBe('true');

  view.rerender(cards(true, true));
  expect(unfinished.dataset.requested).toBe('true');
});

it('releases speculative posters while a detail navigation is pending', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 80);
    });
  const cards = (paused: boolean) => <>
    <Card id="visible" top={10} immediate pauseBackground={paused} />
    <Card id="nearby" top={window.innerHeight + 80} pauseBackground={paused} />
  </>;
  const view = render(cards(false));
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('nearby').dataset.requested).toBe('true');
    view.rerender(cards(true));
    act(() => jest.advanceTimersByTime(300));
    expect(view.getByTestId('visible').dataset.requested).toBe('true');
    expect(view.getByTestId('nearby').dataset.requested).toBe('false');
    view.rerender(cards(false));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('nearby').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it.each([true, false])(
  'limits unfinished posters from the previous viewport (observer starts: %s)',
  observerStarts => {
    jest.useFakeTimers();
    const scroll = jest.replaceProperty(window, 'scrollY', 0);
    const height = window.innerHeight;
    const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return new DOMRect(0, Number(this.dataset.top) - window.scrollY, 100, 80);
      });
    const cards = (inFirstViewport: boolean) => <>
      {Array.from({ length: 8 }, (_, index) => (
        <Card key={index} id={`old-${index}`} top={height - 140}
          immediate={observerStarts && inFirstViewport} />
      ))}
      <Card id="new-view" top={height + 100} />
    </>;
    const view = render(cards(true));
    try {
      act(() => jest.advanceTimersByTime(20));
      expect(view.getByTestId('old-7').dataset.requested).toBe('true');
      scroll.replaceValue(height);
      fireEvent.scroll(window);
      view.rerender(cards(false));
      act(() => jest.advanceTimersByTime(20));
      const oldDownloads = view.getAllByTestId(/^old-/)
        .filter(poster => poster.dataset.requested === 'true');
      expect(oldDownloads).toHaveLength(0);
      expect(view.getByTestId('new-view').dataset.priority).toBe('high');

      scroll.replaceValue(0);
      fireEvent.scroll(window);
      act(() => jest.advanceTimersByTime(20));
      expect(view.getAllByTestId(/^old-/)
        .every(poster => poster.dataset.requested === 'true')).toBe(true);
    } finally {
      view.unmount();
      bounds.mockRestore();
      scroll.restore();
      jest.useRealTimers();
    }
  },
);

it('starts all newly visible posters on a scroll jump while the background slots are full', () => {
  jest.useFakeTimers();
  const scroll = jest.replaceProperty(window, 'scrollY', 0);
  const height = window.innerHeight;
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top) - window.scrollY, 100, 80);
    });
  const view = render(<>
    {Array.from({ length: 4 }, (_, index) => <Card key={index} id={`warm-${index}`} top={height + 20} />)}
    <Card id="fresh-1" top={height + 600} />
    <Card id="fresh-2" top={height + 640} />
    <Card id="still-offscreen" top={height + 1500} />
  </>);
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('warm-3').dataset.requested).toBe('true');
    expect(view.getByTestId('fresh-1').dataset.requested).toBe('false');
    scroll.replaceValue(height + 550);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
    for (const id of ['fresh-1', 'fresh-2']) {
      expect(view.getByTestId(id).dataset.requested).toBe('true');
      expect(view.getByTestId(id).dataset.priority).toBe('high');
    }
    expect(view.getByTestId('still-offscreen').dataset.requested).toBe('false');
    fireEvent.click(view.getByTestId('fresh-1'));
    expect(view.getByTestId('fresh-1').dataset.priority).toBe('low');
    scroll.replaceValue(height + 1_400);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('fresh-2').dataset.requested).toBe('false');
    expect(view.getByTestId('fresh-2').dataset.priority).toBe('low');
    expect(view.getByTestId('still-offscreen').dataset.priority).toBe('high');
  } finally {
    view.unmount();
    bounds.mockRestore();
    scroll.restore();
    jest.useRealTimers();
  }
});

it('parks active background transfers while a viewport poster waits, then resumes them', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 80);
    });
  const cards = (visible: boolean) => <>
    <Card id="background" top={window.innerHeight + 20} />
    {visible && <Card id="viewport" top={20} visible />}
  </>;
  const view = render(cards(false));
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('background').dataset.requested).toBe('true');
    view.rerender(cards(true));
    expect(view.getByTestId('viewport').dataset.priority).toBe('high');
    expect(view.getByTestId('background').dataset.requested).toBe('false');
    act(() => jest.advanceTimersByTime(500));
    expect(view.getByTestId('background').dataset.requested).toBe('false');
    fireEvent.click(view.getByTestId('viewport'));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('background').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('starts a newly mounted visible row while another on-screen poster is still stalled', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 80);
    });
  const cards = (showRow: boolean) => <>
    <Card id="stalled" top={10} visible />
    {showRow && <Card id="new-row" top={100} />}
    {showRow && <Card id="upcoming-row" top={window.innerHeight + 100} />}
  </>;
  const view = render(cards(false));
  try {
    act(() => jest.advanceTimersToNextFrame());
    view.rerender(cards(true));
    act(() => jest.advanceTimersToNextFrame());
    expect(view.getByTestId('new-row').dataset.priority).toBe('high');
    expect(view.getByTestId('upcoming-row').dataset.requested).toBe('false');
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('hands transfers to the new row on a short scroll before visibility callbacks arrive', () => {
  jest.useFakeTimers();
  const scroll = jest.replaceProperty(window, 'scrollY', 0);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top) - window.scrollY, 100, 80);
    });
  const view = render(<>
    <Card id="leaving" top={10} visible />
    <Card id="entering" top={window.innerHeight + 10} />
    <Card id="speculative" top={window.innerHeight + 220} />
  </>);
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('leaving').dataset.priority).toBe('high');

    scroll.replaceValue(120);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('leaving').dataset.requested).toBe('false');
    expect(view.getByTestId('entering').dataset.priority).toBe('high');
    expect(view.getByTestId('speculative').dataset.requested).toBe('false');
  } finally {
    view.unmount();
    bounds.mockRestore();
    scroll.restore();
    jest.useRealTimers();
  }
});

it('keeps server-rendered viewport posters until a different row becomes visible', () => {
  jest.useFakeTimers();
  const scroll = jest.replaceProperty(window, 'scrollY', 0);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top) - window.scrollY, 100, 80);
    });
  const view = render(<>
    <Card id="server-poster" top={20} initiallyRequested nearby={false} />
    <Card id="queued-row" top={window.innerHeight + 20} />
  </>);
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('server-poster').dataset.priority).toBe('high');
    expect(view.getByTestId('queued-row').dataset.requested).toBe('false');

    scroll.replaceValue(window.innerHeight);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('server-poster').dataset.requested).toBe('false');
    expect(view.getByTestId('queued-row').dataset.priority).toBe('high');
  } finally {
    view.unmount();
    bounds.mockRestore();
    scroll.restore();
    jest.useRealTimers();
  }
});

it('replaces distant unfinished requests with the next offscreen row after a fling', () => {
  jest.useFakeTimers();
  const scroll = jest.replaceProperty(window, 'scrollY', 0);
  const height = window.innerHeight;
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top) - window.scrollY, 100, 80);
    });
  const oldCards = ['old-1', 'old-2', 'old-3', 'old-4'];
  const view = render(<>
    {oldCards.map(id => <Card key={id} id={id} top={height + 20} />)}
    <Card id="next-row" top={height + 2_200} />
  </>);
  try {
    act(() => jest.advanceTimersByTime(20));
    for (const id of oldCards) { expect(view.getByTestId(id).dataset.requested).toBe('true'); }
    expect(view.getByTestId('next-row').dataset.requested).toBe('false');

    scroll.replaceValue(height + 1_000);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
    for (const id of oldCards) { expect(view.getByTestId(id).dataset.requested).toBe('false'); }
    expect(view.getByTestId('next-row').dataset.requested).toBe('true');
    expect(view.getByTestId('next-row').dataset.priority).toBe('low');

    scroll.replaceValue(0);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('next-row').dataset.requested).toBe('false');
    for (const id of oldCards) { expect(view.getByTestId(id).dataset.requested).toBe('true'); }
  } finally {
    view.unmount();
    bounds.mockRestore();
    scroll.restore();
    jest.useRealTimers();
  }
});

it('expires stalled background images without discarding a card already visible', () => {
  jest.useFakeTimers();
  const height = window.innerHeight;
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 80);
    });
  const cards = (visible: boolean, promote = false) => <>
    <Card id="first" top={height + 10} immediate={promote} />
    <Card id="enters-view" top={visible ? 10 : height + 20} />
    <Card id="third" top={height + 30} />
    <Card id="fourth" top={height + 40} />
    <Card id="later-row" top={height + 50} />
  </>;
  const view = render(cards(false));
  try {
    act(() => jest.advanceTimersByTime(20));
    view.rerender(cards(true));
    expect(view.getByTestId('later-row').dataset.requested).toBe('false');
    act(() => jest.advanceTimersByTime(4_020));

    expect(view.getByTestId('first').dataset.requested).toBe('false');
    expect(view.getByTestId('enters-view').dataset.priority).toBe('high');
    expect(view.getByTestId('later-row').dataset.requested).toBe('false');
    fireEvent.click(view.getByTestId('enters-view'));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('later-row').dataset.requested).toBe('true');
    view.rerender(cards(true, true));
    expect(view.getByTestId('first').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('retries a stalled poster before it enters view when the user approaches it', () => {
  jest.useFakeTimers();
  const scroll = jest.replaceProperty(window, 'scrollY', 0);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top) - window.scrollY, 100, 80);
    });
  const view = render(<Card id="stalled" top={window.innerHeight + 520} />);
  const poster = view.getByTestId('stalled');
  const scrollTo = (offset: number) => {
    scroll.replaceValue(offset);
    fireEvent.scroll(window);
    act(() => jest.advanceTimersByTime(20));
  };
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(poster.dataset.requested).toBe('true');
    act(() => jest.advanceTimersByTime(10_000));
    expect(poster.dataset.requested).toBe('false');

    scrollTo(250);
    expect(poster.dataset.requested).toBe('true');
    expect(poster.dataset.priority).toBe('low');
    scrollTo(560);
    expect(poster.dataset.priority).toBe('high');
  } finally {
    view.unmount();
    bounds.mockRestore();
    scroll.restore();
    jest.useRealTimers();
  }
});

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
    expect(started('down')).toEqual([6, 7, 8, 9]);

    scrollTop.replaceValue(100);
    view.rerender(cards('up', -200, window.innerHeight + 10));
    nextFrame();
    expect(started('up')).toEqual([0, 1, 2, 3]);

    act(() => jest.advanceTimersByTime(520));
    view.rerender(cards('still', -200, window.innerHeight + 10));
    nextFrame();
    expect(started('still')).toEqual([6, 7, 8, 9]);
  } finally {
    view.unmount();
    bounds.mockRestore();
    scrollTop.restore();
    jest.useRealTimers();
  }
});

it('skips stale work after a fling and starts cards near the new viewport', () => {
  jest.useFakeTimers();
  const scroll = jest.replaceProperty(window, 'scrollY', 0);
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

    bounds.mockClear();
    act(() => jest.advanceTimersByTime(10_000));
    // Expiration checks the active poster, then wakes the queue once.
    // It stays idle after finding the remaining poster is out of range.
    expect(bounds).toHaveBeenCalledTimes(2);

    bounds.mockClear();
    for (const offset of [20, 50, 75, 100, 130, 150]) {
      scroll.replaceValue(offset);
      fireEvent.scroll(window);
      act(() => jest.advanceTimersByTime(20));
    }
    expect(bounds).not.toHaveBeenCalled();

    view.rerender(<>
      <Card key="old" id="old" top={viewportBottom + 80} />
      <Card key="near" id="near" top={viewportBottom + 100} />
    </>);
    expect(view.getByTestId('old').dataset.requested).toBe('false');
    scroll.replaceValue(160);
    act(() => window.dispatchEvent(new Event('scroll')));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('old').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    scroll.restore();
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

it.each(['visibilitychange', 'pagehide'])('resumes an interrupted poster after %s and a long pause', transition => {
  jest.useFakeTimers();
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(() => new DOMRect(0, window.innerHeight + 100, 100, 100));
  const view = render(<Card id="background" top={window.innerHeight + 100} />);
  const poster = view.getByTestId('background');
  try {
    act(() => jest.advanceTimersByTime(20));
    expect(poster.dataset.requested).toBe('true');
    const changeVisibility = transition === 'visibilitychange';
    if (changeVisibility) { hidden.mockReturnValue(true); }
    act(() => { (changeVisibility ? document : window).dispatchEvent(new Event(transition)); });
    expect(poster.dataset.requested).toBe('false');
    act(() => jest.advanceTimersByTime(10_000));

    hidden.mockReturnValue(false);
    act(() => {
      const target = changeVisibility ? document : window;
      target.dispatchEvent(new Event(changeVisibility ? 'visibilitychange' : 'pageshow'));
    });
    act(() => jest.advanceTimersByTime(20));
    expect(poster.dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    hidden.mockRestore();
    jest.useRealTimers();
  }
});

it('resumes stalled and interrupted background posters on reconnect without a scroll', () => {
  jest.useFakeTimers();
  const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top), 100, 80);
    });
  const cards = (includeInterrupted: boolean) => <>
    <Card id="stalled" top={window.innerHeight + 100} />
    {includeInterrupted && <Card id="interrupted" top={window.innerHeight + 200} />}
  </>;
  const view = render(cards(false));
  try {
    act(() => jest.advanceTimersByTime(4_040));
    expect(view.getByTestId('stalled').dataset.requested).toBe('false');
    view.rerender(cards(true));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('interrupted').dataset.requested).toBe('true');

    online.mockReturnValue(false);
    fireEvent.error(view.getByTestId('interrupted').querySelector('img')!);
    expect(view.getByTestId('interrupted').dataset.requested).toBe('false');
    fireEvent(window, new Event('offline'));
    act(() => jest.advanceTimersByTime(10_000));
    expect(view.getByTestId('stalled').dataset.requested).toBe('false');

    online.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    act(() => jest.advanceTimersByTime(20));
    expect(view.getByTestId('stalled').dataset.requested).toBe('true');
    expect(view.getByTestId('interrupted').dataset.requested).toBe('true');
  } finally {
    view.unmount();
    bounds.mockRestore();
    online.mockRestore();
    jest.useRealTimers();
  }
});
