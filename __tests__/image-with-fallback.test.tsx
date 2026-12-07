import ImageWithFallback from '@/components/image/ImageWithFallback';
import { ImageFallbackDebugContext } from '@/components/image/ImageFallbackDebugContext';
import { queueVisibleImageProbe } from '@/components/image/visible-image-probe';
import { AppStateContext } from '@/app/AppState';
import { INITIAL_UPLOAD_STATE } from '@/admin/upload';
import { act, fireEvent, render } from '@testing-library/react';

const mockImageRender = jest.fn();
const actualGetImageProps = jest.requireActual('next/image').getImageProps;

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({
    alt,
    className,
    onError,
    onLoad,
    ref,
    src,
    unoptimized,
  }: {
    alt: string
    className?: string
    onError?: React.ReactEventHandler<HTMLImageElement>
    onLoad?: React.ReactEventHandler<HTMLImageElement>
    ref?: React.Ref<HTMLImageElement>
    src: string
    unoptimized?: boolean
  }) => {
    mockImageRender();
    // Match Next's render-time validation for local paths with a query string.
    if (src.startsWith('/') && src.includes('?')) {
      actualGetImageProps({ src, alt, width: 640, height: 400, unoptimized });
    }
    return <img
      ref={ref}
      alt={alt}
      className={className}
      src={unoptimized
        ? src
        : `/_next/image?url=${encodeURIComponent(src)}&w=640&q=75`}
      onError={onError}
      onLoad={onLoad}
    />;
  },
}));

describe('optimized image fallback', () => {
  beforeEach(() => {
    jest.spyOn(HTMLImageElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 100, 300, 200));
  });
  afterEach(() => { jest.restoreAllMocks(); });

  it('releases only unfinished opt-in images after they leave the DOM', () => {
    const images = (placeholderOnly = false) => <>
      <ImageWithFallback src="/pending.jpg" alt="Pending" width={300} height={200}
        {...{ cancelOnUnmount: true, placeholderOnly }} />
      <ImageWithFallback src="/loaded.jpg" alt="Loaded" width={300} height={200}
        {...{ cancelOnUnmount: true, placeholderOnly }} />
    </>;
    const view = render(images());
    const pending = view.getByAltText('Pending');
    const loaded = view.getByAltText('Loaded');
    pending.setAttribute('srcset', '/pending-2x.jpg 2x');
    Object.defineProperty(loaded, 'complete', { value: true });

    view.rerender(images(true));

    expect(pending.isConnected).toBe(false);
    expect(pending.getAttribute('srcset')).toBeNull();
    expect(pending.getAttribute('src')).toMatch(/^data:image\/gif/);
    expect(loaded.getAttribute('src')).toContain('loaded.jpg');
  });

  it('loads a versioned local thumbnail directly and still optimizes plain paths', () => {
    const view = render(<>
      <ImageWithFallback src="/thumb.jpg?v=2" alt="Versioned" width={320} height={200} />
      <ImageWithFallback src="/plain.jpg" alt="Plain" width={320} height={200} />
    </>);
    expect(view.getByAltText('Versioned').getAttribute('src')).toBe('/thumb.jpg?v=2');
    expect(view.getByAltText('Plain').getAttribute('src')).toMatch(/^\/_next\/image\?/);
  });

  it('reads the optimizer cooldown once across repeated image mounts', () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem');
    for (const offset of [0, 24]) {
      const view = render(<>{Array.from({ length: 24 }, (_, index) => (
        <ImageWithFallback key={index} src={`/poster-${offset + index}.jpg`}
          alt="Poster" width={300} height={200} fallbackToUnoptimized />
      ))}</>);
      view.unmount();
    }
    expect(getItem.mock.calls.filter(([key]) => key === 'media-panel:image-optimizer-unavailable'))
      .toHaveLength(1);
  });

  it('releases image resize observations after load or DOM recovery', () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    const observe = jest.fn();
    const unobserve = jest.fn();
    const disconnect = jest.fn();
    let notify!: ResizeObserverCallback;
    const observer = { observe, unobserve, disconnect } as unknown as ResizeObserver;
    globalThis.ResizeObserver = jest.fn(callback => {
      notify = callback;
      return observer;
    }) as unknown as typeof ResizeObserver;
    jest.useFakeTimers();
    const onImageReady = jest.fn();
    const view = render(<>
      <ImageWithFallback src="/loaded.jpg" alt="Loaded" width={300} height={200} />
      <ImageWithFallback src="/resized.jpg" alt="Resized" width={300} height={200}
        onImageReady={onImageReady} />
    </>);
    try {
      const loaded = view.getByAltText('Loaded');
      const resized = view.getByAltText('Resized');
      expect(observe).toHaveBeenCalledTimes(2);
      fireEvent.load(loaded);
      expect(unobserve).toHaveBeenCalledWith(loaded);
      expect(unobserve).not.toHaveBeenCalledWith(resized);
      expect(disconnect).not.toHaveBeenCalled();

      Object.defineProperties(resized, {
        complete: { value: true },
        naturalWidth: { value: 300 },
      });
      act(() => {
        notify([{
          target: resized,
          borderBoxSize: [],
          contentBoxSize: [],
          contentRect: resized.getBoundingClientRect(),
          devicePixelContentBoxSize: [],
        }], observer);
        jest.advanceTimersToNextFrame();
      });
      expect(unobserve).toHaveBeenCalledWith(resized);
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(onImageReady).toHaveBeenCalledTimes(1);
      fireEvent.load(resized);
      expect(onImageReady).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
      globalThis.ResizeObserver = originalResizeObserver;
      jest.useRealTimers();
    }
  });

  it('updates a loaded image for fallback debugging without rerendering it on menu changes', () => {
    const image = <ImageWithFallback src="/poster.jpg" alt="Poster" width={300} height={200} />;
    const tree = (isCommandKOpen: boolean, debug = false) => <AppStateContext
      value={{ uploadState: INITIAL_UPLOAD_STATE, isCommandKOpen, shouldDebugImageFallbacks: debug }}
    >
      <ImageFallbackDebugContext value={debug}>{image}</ImageFallbackDebugContext>
    </AppStateContext>;
    const view = render(tree(false));
    const poster = view.getByAltText('Poster');
    const placeholder = poster.nextElementSibling;
    expect(placeholder).toBeTruthy();
    fireEvent.load(poster);
    expect(placeholder?.isConnected).toBe(false);

    mockImageRender.mockClear();
    view.rerender(tree(true));
    expect(mockImageRender).not.toHaveBeenCalled();

    view.rerender(tree(true, true));
    expect(poster.nextElementSibling).toBeTruthy();
    view.rerender(tree(true));
    expect(poster.nextElementSibling).toBeNull();
  });

  it('releases a loaded card blur and shows it again for a new source', () => {
    const blurDataURL = 'data:image/jpeg;base64,dGlueQ==';
    const poster = (src: string) => <ImageWithFallback
      src={src} alt="Poster" width={300} height={200}
      blurDataURL={blurDataURL} revealBeforeHydration
    />;
    const view = render(poster('/poster.jpg'));
    const findBlur = () => view.container.querySelector('img[src^="data:"]');
    const load = () => fireEvent.load(view.container.querySelector('img')!);
    expect(findBlur()).toBeTruthy();
    load();
    expect(findBlur()).toBeNull();
    view.rerender(poster('/replacement.jpg'));
    expect(findBlur()).toBeTruthy();
    load();
    expect(findBlur()).toBeNull();
  });

  it('renders only the inline blur during the remote image cooldown', () => {
    const tiny = 'data:image/jpeg;base64,dGlueQ==';
    const src = 'https://storage.example/cooling-poster.jpg';
    const { container } = render(<ImageWithFallback
      src={src}
      width={300}
      height={200}
      alt="Poster"
      blurDataURL={tiny}
      placeholderOnly
    />);
    expect(Array.from(container.querySelectorAll('img'), image => image.src)).toEqual([tiny]);
  });

  it('keeps the inline poster visible when both image routes fail', () => {
    const tiny = 'data:image/jpeg;base64,dGlueQ==';
    const src = 'https://storage.example/broken-poster.jpg';
    const { container } = render(<ImageWithFallback
      src={src}
      width={300}
      height={200}
      alt="Poster"
      blurDataURL={tiny}
      fallbackToUnoptimized
      revealBeforeHydration
      showLoadingIndicator
    />);
    const [image, placeholder] = container.querySelectorAll('img');
    expect(placeholder.src).toBe(tiny);
    expect(placeholder.isConnected).toBe(true);

    fireEvent.error(image);
    expect(image.src).toBe(src);
    fireEvent.error(image);
    expect(image.className).toContain('opacity-0');
    expect(placeholder.isConnected).toBe(true);
  });

  it('keeps a transformed image until it really errors', () => {
    jest.useFakeTimers();
    const { container } = render(<ImageWithFallback
      src="https://storage.example/video-poster.jpg"
      width={300}
      height={200}
      alt="Poster"
      fallbackToUnoptimized
    />);
    const image = container.querySelector('img')!;

    expect(image.src).toContain('/_next/image');
    jest.advanceTimersByTime(10_000);
    expect(image.src).toContain('/_next/image');

    fireEvent.error(image);
    expect(container.querySelector('img')?.src).toBe(
      'https://storage.example/video-poster.jpg',
    );
    jest.useRealTimers();
  });

  it('remembers a failed transformation when the card remounts', () => {
    const src = 'https://storage.example/new-video-poster.jpg';
    const first = render(<ImageWithFallback
      src={src}
      width={300}
      height={200}
      alt="Poster"
      fallbackToUnoptimized
    />);
    fireEvent.error(first.container.querySelector('img')!);
    first.unmount();

    const second = render(<ImageWithFallback
      src={src}
      width={300}
      height={200}
      alt="Poster"
      fallbackToUnoptimized
    />);
    expect(second.container.querySelector('img')?.src).toBe(src);
  });

  it('tries the direct image only when the visible optimizer request stalls', () => {
    jest.useFakeTimers();
    const direct = document.createElement('img');
    const createImage = jest.spyOn(window, 'Image').mockImplementation(() => direct);
    const src = 'https://storage.example/stalled-transform.jpg';
    try {
      const renderImage = (visible: boolean) => <ImageWithFallback
        src={src} width={300} height={200} alt="Poster"
        fallbackToUnoptimized recoverVisibleImage={visible}
      />;
      const view = render(renderImage(false));
      act(() => { jest.advanceTimersByTime(10_000); });
      expect(createImage).not.toHaveBeenCalled();

      view.rerender(renderImage(true));
      act(() => { jest.advanceTimersByTime(4_000); });
      expect(direct.src).toBe(src);
      expect(view.getByAltText('Poster').getAttribute('src')).toContain('/_next/image');
      fireEvent.load(direct);
      expect(view.getByAltText('Poster').getAttribute('src')).toBe(src);

      view.unmount();
      const remountedImage = render(renderImage(false)).getByAltText('Poster');
      expect(remountedImage.getAttribute('src')).toContain('/_next/image');
    } finally {
      createImage.mockRestore();
      jest.useRealTimers();
    }
  });

  it('shares browser recovery listeners across unresolved posters and releases them', () => {
    const add = jest.spyOn(window, 'addEventListener');
    const remove = jest.spyOn(window, 'removeEventListener');
    const view = render(<>{[1, 2, 3].map(id => <ImageWithFallback key={id}
      src={`https://storage.example/shared-listener-${id}.jpg`}
      width={300} height={200} alt={`Poster ${id}`}
      fallbackToUnoptimized recoverVisibleImage
    />)}</>);
    try {
      const online = add.mock.calls.filter(([event]) => event === 'online');
      expect(online).toHaveLength(1);
      const [event, listener] = online[0];
      fireEvent.load(view.getByAltText('Poster 1'));
      expect(remove).not.toHaveBeenCalledWith(event, listener);
      fireEvent.load(view.getByAltText('Poster 2'));
      fireEvent.load(view.getByAltText('Poster 3'));
      expect(remove).toHaveBeenCalledWith(event, listener);
    } finally {
      view.unmount();
    }
  });

  it('lets the optimized image finish when the direct recovery request fails', () => {
    jest.useFakeTimers();
    const direct = document.createElement('img');
    const createImage = jest.spyOn(window, 'Image').mockImplementation(() => direct);
    try {
      const view = render(<ImageWithFallback
        src="https://storage.example/slow-optimizer.jpg"
        width={300} height={200} alt="Poster"
        fallbackToUnoptimized recoverVisibleImage
      />);
      act(() => { jest.advanceTimersByTime(4_000); });
      fireEvent.error(direct);
      const image = view.getByAltText('Poster');
      fireEvent.load(image);
      expect(image.getAttribute('src')).toContain('/_next/image');
      expect(direct.onload).toBeNull();
      act(() => { jest.advanceTimersByTime(5_000); });
      expect(createImage).toHaveBeenCalledTimes(1);
    } finally {
      createImage.mockRestore();
      jest.useRealTimers();
    }
  });

  it.each(['error', 'timeout'])('retries a visible probe once after %s', failure => {
    jest.useFakeTimers();
    const probes: HTMLImageElement[] = [];
    jest.spyOn(window, 'Image').mockImplementation(() => {
      const image = document.createElement('img');
      probes.push(image);
      return image;
    });
    const src = 'https://storage.example/retry-visible.jpg';
    const view = render(<ImageWithFallback
      src={src} width={300} height={200} alt="Poster"
      fallbackToUnoptimized recoverVisibleImage />);
    try {
      act(() => { jest.advanceTimersByTime(4_000); });
      expect(probes).toHaveLength(1);
      if (failure === 'error') { fireEvent.error(probes[0]); }
      else { act(() => { jest.advanceTimersByTime(5_000); }); }

      act(() => { jest.advanceTimersByTime(1_799); });
      expect(probes).toHaveLength(1);
      act(() => { jest.advanceTimersByTime(1); });
      expect(probes).toHaveLength(2);
      expect(probes[1].src).toBe(src);
      expect(view.getByAltText('Poster').getAttribute('src')).toContain('/_next/image');

      fireEvent.error(probes[1]);
      act(() => { jest.advanceTimersByTime(20_000); });
      expect(probes).toHaveLength(2);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('limits simultaneous stalled-image probes and drops cards that leave view', () => {
    jest.useFakeTimers();
    const requested: HTMLImageElement[] = [];
    const createImage = jest.spyOn(window, 'Image').mockImplementation(() => {
      const image = document.createElement('img');
      requested.push(image);
      return image;
    });
    try {
      const renderCards = (visible: number[]) => visible.map(id => (
        <ImageWithFallback key={id} src={`https://storage.example/stalled-${id}.jpg`}
          width={300} height={200} alt={`Poster ${id}`}
          fallbackToUnoptimized recoverVisibleImage
        />
      ));
      const view = render(renderCards([1, 2, 3, 4, 5]));
      act(() => { jest.advanceTimersByTime(4_000); });
      expect(createImage).toHaveBeenCalledTimes(3);

      view.rerender(renderCards([1, 2, 3, 5]));
      fireEvent.error(requested[0]);
      expect(createImage).toHaveBeenCalledTimes(4);
      expect(requested[3].src).toBe('https://storage.example/stalled-5.jpg');

      view.rerender(renderCards([1, 2, 3, 5, 6]));
      act(() => { jest.advanceTimersByTime(4_000); });
      expect(createImage).toHaveBeenCalledTimes(4);
      act(() => { jest.advanceTimersByTime(1_000); });
      expect(requested[1].hasAttribute('src')).toBe(false);
      expect(requested[4].src).toBe('https://storage.example/stalled-6.jpg');
      view.unmount();
    } finally {
      createImage.mockRestore();
      jest.useRealTimers();
    }
  });

  it('shares a Drive retry across cards without using an extra recovery slot', () => {
    const requested: HTMLImageElement[] = [];
    jest.spyOn(window, 'Image').mockImplementation(() => {
      const image = document.createElement('img');
      requested.push(image);
      return image;
    });
    const cancels: (() => void)[] = [];
    const visible = () => true;
    const first = jest.fn();
    const second = jest.fn();
    const outside = jest.fn();
    const source = 'https://storage.example/shared-poster.jpg';
    const key = `drive-retry:${source}`;
    let isOutsideVisible = true;
    try {
      const firstUrl = `${source}?posterRetry=1`;
      cancels.push(queueVisibleImageProbe(firstUrl, visible, first, { key }));
      cancels.push(queueVisibleImageProbe(`${source}?posterRetry=2`, visible, second, { key }));
      cancels.push(queueVisibleImageProbe(`${source}?posterRetry=3`, () => isOutsideVisible, outside, { key }));
      for (const id of [1, 2, 3]) {
        cancels.push(queueVisibleImageProbe(`https://storage.example/other-${id}.jpg`, visible, jest.fn()));
      }
      expect(requested.map(image => image.src)).toEqual([
        firstUrl, 'https://storage.example/other-1.jpg', 'https://storage.example/other-2.jpg',
      ]);

      cancels[0]();
      isOutsideVisible = false;
      expect(requested[0].src).toBe(firstUrl);
      fireEvent.load(requested[0]);
      expect(first).not.toHaveBeenCalled();
      expect(outside).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledWith(firstUrl);
      expect(requested[3].src).toBe('https://storage.example/other-3.jpg');
    } finally {
      cancels.forEach(cancel => cancel());
    }
  });

  it('skips a pending fallback when a scroll moves the image out of view', () => {
    jest.useFakeTimers();
    const createImage = jest.spyOn(window, 'Image');
    try {
      const view = render(<ImageWithFallback src="https://storage.example/moved.jpg"
        width={300} height={200} alt="Poster" fallbackToUnoptimized recoverVisibleImage />);
      Object.defineProperty(view.getByAltText('Poster'), 'getBoundingClientRect', {
        value: () => new DOMRect(0, -400, 300, 200),
      });
      act(() => { jest.advanceTimersByTime(4_000); });
      expect(createImage).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not start queued recovery requests while clearing the old visible cards', async () => {
    jest.useFakeTimers();
    const requested: HTMLImageElement[] = [];
    jest.spyOn(window, 'Image').mockImplementation(() => {
      const image = document.createElement('img');
      requested.push(image);
      return image;
    });
    const cards = (visible: boolean) => Array.from({ length: 6 }, (_, id) => (
      <ImageWithFallback key={id} src={`https://storage.example/old-detail-${id}.jpg`}
        width={300} height={200} alt={`Poster ${id}`}
        fallbackToUnoptimized recoverVisibleImage={visible} />
    ));
    const view = render(cards(true));
    try {
      act(() => jest.advanceTimersByTime(4_000));
      expect(requested).toHaveLength(3);

      view.rerender(cards(false));
      act(() => jest.runAllTicks());
      expect(requested).toHaveLength(3);
      expect(requested.every(image => !image.hasAttribute('src'))).toBe(true);

      view.rerender(cards(true));
      act(() => jest.advanceTimersByTime(4_000));
      expect(requested).toHaveLength(6);

      const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      fireEvent(window, new Event('offline'));
      act(() => jest.advanceTimersByTime(10_000));
      expect(requested).toHaveLength(6);
      expect(requested.every(image => !image.hasAttribute('src'))).toBe(true);
      online.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      act(() => jest.advanceTimersByTime(4_000));
      expect(requested).toHaveLength(9);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('restores a visible poster after both paths fail offline', () => {
    jest.useFakeTimers();
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const direct = document.createElement('img');
    const createImage = jest.spyOn(window, 'Image').mockImplementation(() => direct);
    const src = 'https://storage.example/reconnect-poster.jpg';
    const view = render(<ImageWithFallback src={src} width={300} height={200}
      alt="Poster" fallbackToUnoptimized recoverVisibleImage />);
    try {
      fireEvent.error(view.getByAltText('Poster'));
      const failed = view.getByAltText('Poster');
      expect(failed.getAttribute('src')).toBe(src);
      fireEvent.error(failed);
      expect(failed.className).toContain('opacity-0');
      act(() => { jest.advanceTimersByTime(6_000); });
      expect(createImage).not.toHaveBeenCalled();

      online.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      act(() => { jest.advanceTimersByTime(0); });
      expect(direct.src).toBe(src);
      expect(view.getByAltText('Poster')).toBe(failed);
      fireEvent.load(direct);

      const retry = view.getByAltText('Poster');
      expect(retry).not.toBe(failed);
      expect(retry.getAttribute('src')).toBe(src);
      fireEvent.load(retry);
      expect(retry.className).not.toContain('opacity-0');
      act(() => { jest.advanceTimersByTime(10_000); });
      expect(createImage).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('retries a failed versioned local poster when it scrolls into view', () => {
    jest.useFakeTimers();
    const probe = document.createElement('img');
    const createImage = jest.spyOn(window, 'Image').mockImplementation(() => probe);
    const src = '/posters/local-card.jpg?v=2';
    const card = (visible: boolean) => <ImageWithFallback src={src} width={300} height={200}
      alt="Local poster" fallbackToUnoptimized recoverVisibleImage={visible} />;
    const view = render(card(false));
    try {
      const failed = view.getByAltText('Local poster');
      expect(failed.getAttribute('src')).toBe(src);
      fireEvent.error(failed);
      act(() => jest.advanceTimersByTime(4_000));
      expect(createImage).not.toHaveBeenCalled();

      view.rerender(card(true));
      act(() => jest.advanceTimersByTime(1_000));
      expect(createImage).toHaveBeenCalledTimes(1);
      expect(probe.getAttribute('src')).toBe(src);
      fireEvent.load(probe);
      expect(view.getByAltText('Local poster')).not.toBe(failed);
      fireEvent.load(view.getByAltText('Local poster'));
      expect(view.getByAltText('Local poster').className).not.toContain('opacity-0');
    } finally {
      view.unmount();
      createImage.mockRestore();
      jest.useRealTimers();
    }
  });

  it('restarts a stalled direct Grid image and releases the visible queue if it remains stalled', () => {
    jest.useFakeTimers();
    const onImageUnavailable = jest.fn();
    const probe = document.createElement('img');
    jest.spyOn(window, 'Image').mockImplementation(() => probe);
    jest.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 100, 300, 200));
    const src = '/posters/stalled-card.jpg?v=2';
    const poster = (visible: boolean) => <ImageWithFallback src={src} width={300} height={200}
      alt="Poster" fallbackToUnoptimized recoverVisibleImage={visible} cancelOnUnmount
      showLoadingIndicator onImageUnavailable={onImageUnavailable} />;
    const view = render(poster(true));
    try {
      const first = view.getByAltText('Poster');
      act(() => { jest.advanceTimersByTime(8_000); });
      expect(view.queryByAltText('Poster')).toBeNull();
      expect(first.getAttribute('src')).toMatch(/^data:image\/gif/);
      act(() => jest.advanceTimersToNextFrame());
      const retried = view.getByAltText('Poster');
      expect(retried).not.toBe(first);
      expect(retried.getAttribute('src')).toBe(src);
      expect(onImageUnavailable).not.toHaveBeenCalled();

      view.rerender(poster(false));
      act(() => { jest.advanceTimersByTime(8_000); });
      expect(retried.isConnected).toBe(false);
      expect(retried.getAttribute('src')).toMatch(/^data:image\/gif/);
      expect(view.queryByAltText('Poster')).toBeNull();
      expect(onImageUnavailable).toHaveBeenCalledTimes(1);

      act(() => { jest.advanceTimersByTime(1_000); });
      expect(probe.getAttribute('src')).toBe(src);
      fireEvent.load(probe);
      const recovered = view.getByAltText('Poster');
      expect(recovered.getAttribute('src')).toBe(src);
      fireEvent.load(recovered);
      expect(recovered.className).not.toContain('opacity-0');
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('recovers a visible direct image that fails after an earlier load', () => {
    jest.useFakeTimers();
    const probe = document.createElement('img');
    const createImage = jest.spyOn(window, 'Image').mockImplementation(() => probe);
    const view = render(<ImageWithFallback src="/posters/reloaded.jpg?v=1"
      width={300} height={200} alt="Poster" fallbackToUnoptimized recoverVisibleImage />);
    try {
      const poster = view.getByAltText('Poster');
      fireEvent.load(poster);
      fireEvent.error(poster);
      expect(poster.className).toContain('opacity-0');
      act(() => jest.advanceTimersByTime(1_000));
      expect(createImage).toHaveBeenCalledTimes(1);
      fireEvent.load(probe);
      expect(view.getByAltText('Poster')).not.toBe(poster);
    } finally {
      view.unmount();
      createImage.mockRestore();
      jest.useRealTimers();
    }
  });

  it('tries the optimizer on remount if the direct fallback also failed', () => {
    const src = 'https://storage.example/recover-transform.jpg';
    const poster = <ImageWithFallback src={src} width={300} height={200}
      alt="Poster" fallbackToUnoptimized />;
    const first = render(poster);
    fireEvent.error(first.container.querySelector('img')!);
    expect(first.container.querySelector('img')?.src).toBe(src);
    fireEvent.error(first.container.querySelector('img')!);
    first.unmount();

    const retried = render(poster).container.querySelector('img');
    expect(retried?.src).toContain('/_next/image');
  });

  it('tries a previously failed transformation again after its cooldown', () => {
    const src = 'https://storage.example/between-scrolls.jpg';
    const poster = <ImageWithFallback src={src} width={300} height={200}
      alt="Poster" fallbackToUnoptimized />;
    const first = render(poster);
    fireEvent.error(first.container.querySelector('img')!);
    first.unmount();

    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    try {
      const retried = render(poster).container.querySelector('img');
      expect(retried?.src).toContain('/_next/image');
    } finally {
      clock.mockRestore();
    }
  });

  it('gives cached transforms one frame before bypassing an unavailable optimizer', () => {
    const animationFrames: FrameRequestCallback[] = [];
    const requestFrameSpy = jest.spyOn(window, 'requestAnimationFrame')
      .mockImplementation(callback => {
        animationFrames.push(callback);
        return animationFrames.length;
      });
    const failTransform = (name: string) => {
      const failed = render(<ImageWithFallback
        src={`https://storage.example/${name}.jpg`}
        width={300}
        height={200}
        alt="Failed poster"
        fallbackToUnoptimized
      />);
      fireEvent.error(failed.container.querySelector('img')!);
      fireEvent.load(failed.container.querySelector('img')!);
    };
    failTransform('first-quota-failure');
    expect(animationFrames).toHaveLength(0);
    const unaffected = render(<ImageWithFallback
      src="https://storage.example/unaffected.jpg"
      width={300}
      height={200}
      alt="Unaffected poster"
      fallbackToUnoptimized
    />);
    expect(animationFrames).toHaveLength(0);
    expect(unaffected.container.querySelector('img')?.src).toContain('/_next/image');
    failTransform('second-quota-failure');

    const nextSrc = 'https://storage.example/next-poster.jpg';
    const next = render(<ImageWithFallback
      src={nextSrc}
      width={300}
      height={200}
      alt="Next poster"
      fallbackToUnoptimized
    />);
    expect(next.container.querySelector('img')?.src).toContain('/_next/image');
    act(() => animationFrames.splice(0).forEach(callback => callback(0)));
    expect(next.container.querySelector('img')?.src).toBe(nextSrc);
    requestFrameSpy.mockRestore();
  });

  it('keeps a transformed response that resolves from browser cache', () => {
    const animationFrames: FrameRequestCallback[] = [];
    const requestFrameSpy = jest.spyOn(window, 'requestAnimationFrame')
      .mockImplementation(callback => {
        animationFrames.push(callback);
        return animationFrames.length;
      });
    const src = 'https://storage.example/cached-poster.jpg';
    const cached = render(<ImageWithFallback
      src={src}
      width={300}
      height={200}
      alt="Cached poster"
      fallbackToUnoptimized
    />);
    const image = cached.container.querySelector('img')!;

    fireEvent.load(image);
    act(() => animationFrames.splice(0).forEach(callback => callback(0)));
    expect(cached.container.querySelector('img')?.src)
      .toContain('/_next/image');
    requestFrameSpy.mockRestore();
  });

  it('uses the optimizer again after the temporary bypass expires', () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    const requestFrame = jest.spyOn(window, 'requestAnimationFrame');
    try {
      const { container } = render(<ImageWithFallback
        src="https://storage.example/after-cooldown.jpg"
        width={300}
        height={200}
        alt="Poster"
        fallbackToUnoptimized
      />);
      expect(requestFrame).not.toHaveBeenCalled();
      expect(container.querySelector('img')?.src).toContain('/_next/image');
    } finally {
      requestFrame.mockRestore();
      clock.mockRestore();
    }
  });
});
