import InlineVideoPreview from '@/media/InlineVideoPreview';
import { act, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';

describe('inline video preview', () => {
  it('repairs a preview once for a wake event burst and cancels on removal', () => {
    jest.useFakeTimers();
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const view = render(<InlineVideoPreview src="/preview.mp4" active onError={jest.fn()} />);
    try {
      expect(play).toHaveBeenCalledTimes(1);
      act(() => {
        window.dispatchEvent(new Event('pageshow'));
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('resume'));
        document.dispatchEvent(new Event('visibilitychange'));
        jest.advanceTimersToNextFrame();
      });
      expect(play).toHaveBeenCalledTimes(2);
      fireEvent(window, new Event('focus'));
      view.unmount();
      act(() => jest.advanceTimersToNextFrame());
      expect(play).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount();
      play.mockRestore();
      jest.useRealTimers();
    }
  });

  it('keeps the source during a React effect replay and releases it on removal', () => {
    const pause = jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const load = jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    try {
      const { container, unmount } = render(<StrictMode>
        <InlineVideoPreview src="/preview.mp4" active={false} onError={jest.fn()} />
      </StrictMode>);
      const video = container.querySelector('video')!;
      expect(video.getAttribute('src')).toBe('/preview.mp4');
      unmount();
      expect(video.hasAttribute('src')).toBe(false);
      expect(load.mock.contexts.filter(element => element === video)).toHaveLength(1);
    } finally {
      pause.mockRestore();
      load.mockRestore();
    }
  });

  it('keeps a warmed video behind its poster until activation', () => {
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const pause = jest.spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => undefined);
    try {
      const { container, rerender } = render(<InlineVideoPreview
        src="preview.mp4"
        active={false}
        onError={jest.fn()}
      />);
      const video = container.querySelector('video')!;
      fireEvent.loadedData(video);
      expect(video.classList.contains('opacity-0')).toBe(true);
      expect(play).not.toHaveBeenCalled();

      rerender(<InlineVideoPreview src="preview.mp4" active onError={jest.fn()} />);
      expect(container.querySelector('video')).toBe(video);
      expect(video.classList.contains('opacity-0')).toBe(true);
      expect(play).toHaveBeenCalledTimes(1);
      fireEvent.playing(video);
      expect(video.classList.contains('opacity-100')).toBe(true);
    } finally {
      play.mockRestore();
      pause.mockRestore();
    }
  });

  it('stays transparent until a frame is ready and keeps it during buffering', () => {
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockResolvedValue(undefined);
    const pauseSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'pause',
    ).mockImplementation(() => undefined);
    const { container, rerender } = render(<div>
      <img src="poster.jpg" alt="Poster" />
      <InlineVideoPreview
        src="preview.mp4"
        active
        onError={jest.fn()}
      />
    </div>);
    const poster = container.querySelector('img')!;
    const video = container.querySelector('video')!;

    expect(poster).not.toBeNull();
    expect(video.classList.contains('opacity-0')).toBe(true);
    expect(video.controls).toBe(false);
    expect(video.autoplay).toBe(false);
    expect(video.defaultMuted && video.muted && video.playsInline).toBe(true);

    fireEvent.loadedData(video);
    fireEvent.canPlay(video);
    expect(video.classList.contains('opacity-0')).toBe(true);
    fireEvent.playing(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
    expect(poster).not.toBeNull();

    fireEvent.waiting(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
    expect(poster).not.toBeNull();

    fireEvent.pause(video);
    expect(video.classList.contains('opacity-0')).toBe(true);

    rerender(<div>
      <img src="poster.jpg" alt="Poster" />
      <InlineVideoPreview
        src="preview.mp4"
        active={false}
        onError={jest.fn()}
      />
    </div>);
    expect(pauseSpy).toHaveBeenCalled();
    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('retries a transient play rejection without requiring a page refresh', async () => {
    jest.useFakeTimers();
    let attempts = 0;
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockImplementation(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('mobile resume race'))
        : Promise.resolve();
    });
    const pauseSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'pause',
    ).mockImplementation(() => undefined);

    render(<InlineVideoPreview
      src="preview.mp4"
      active
      onError={jest.fn()}
    />);
    await act(async () => {
      jest.runOnlyPendingTimers();
      await Promise.resolve();
    });
    act(() => { jest.advanceTimersByTime(180); });

    expect(attempts).toBe(2);
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    jest.useRealTimers();
  });

  it('plays a newly decoded queue candidate immediately', () => {
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockResolvedValue(undefined);
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onPrepared={() => true}
      onError={jest.fn()}
    />);

    fireEvent.loadedData(container.querySelector('video')!);
    expect(playSpy).toHaveBeenCalled();
    playSpy.mockRestore();
  });

  it('does not miss activation when canplay arrives without loadeddata', () => {
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockResolvedValue(undefined);
    const onPrepared = jest.fn(() => true);
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onPrepared={onPrepared}
      onError={jest.fn()}
    />);

    fireEvent.canPlay(container.querySelector('video')!);
    expect(onPrepared).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalled();
    playSpy.mockRestore();
  });

  it('allows a slow transfer to continue while startup makes progress', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'load',
    ).mockImplementation(() => undefined);
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={jest.fn()}
    />);
    const video = container.querySelector('video')!;

    loadSpy.mockClear();
    act(() => { jest.advanceTimersByTime(5000); });
    fireEvent.progress(video);
    fireEvent.stalled(video);
    act(() => { jest.advanceTimersByTime(12_000); });
    expect(loadSpy).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(180); });
    expect(loadSpy).toHaveBeenCalled();

    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it('does not reload a preview that decodes before a scheduled retry', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(HTMLMediaElement.prototype, 'load');
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={jest.fn()}
    />);
    const video = container.querySelector('video')!;

    loadSpy.mockClear();
    fireEvent.error(video);
    fireEvent.loadedData(video);
    act(() => { jest.advanceTimersByTime(180); });
    expect(loadSpy).not.toHaveBeenCalled();

    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it('restarts a decoder that never produces its first frame', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'load',
    ).mockImplementation(() => undefined);
    render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={jest.fn()}
    />);

    loadSpy.mockClear();
    act(() => { jest.advanceTimersByTime(8200); });
    expect(loadSpy).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(12_000 + 180 - 8200); });
    expect(loadSpy).toHaveBeenCalled();

    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it('releases a permanently broken decoder slot after bounded retries', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'load',
    ).mockImplementation(() => undefined);
    const onError = jest.fn();
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={onError}
    />);
    const video = container.querySelector('video')!;

    [180, 500, 1200, 2500].forEach(delay => {
      fireEvent.error(video);
      act(() => { jest.advanceTimersByTime(delay); });
    });
    fireEvent.error(video);
    fireEvent.error(video);
    act(() => { jest.advanceTimersByTime(12_000); });
    expect(onError).toHaveBeenCalledTimes(1);

    loadSpy.mockRestore();
    jest.useRealTimers();
  });
});
