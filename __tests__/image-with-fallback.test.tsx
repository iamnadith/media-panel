import ImageWithFallback from '@/components/image/ImageWithFallback';
import { act, fireEvent, render } from '@testing-library/react';

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({
    alt,
    className,
    onError,
    onLoad,
    src,
    unoptimized,
  }: {
    alt: string
    className?: string
    onError?: React.ReactEventHandler<HTMLImageElement>
    onLoad?: React.ReactEventHandler<HTMLImageElement>
    src: string
    unoptimized?: boolean
  }) => <img
    alt={alt}
    className={className}
    src={unoptimized
      ? src
      : `/_next/image?url=${encodeURIComponent(src)}&w=640&q=75`}
    onError={onError}
    onLoad={onLoad}
  />,
}));

describe('optimized image fallback', () => {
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
    expect(placeholder.parentElement?.className).toContain('opacity-100');

    fireEvent.error(image);
    expect(image.src).toBe(src);
    fireEvent.error(image);
    expect(image.className).toContain('opacity-0');
    expect(placeholder.parentElement?.className).toContain('opacity-100');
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
