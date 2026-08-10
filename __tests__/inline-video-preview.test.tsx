import InlineVideoPreview from '@/media/InlineVideoPreview';
import { fireEvent, render } from '@testing-library/react';

describe('inline video preview', () => {
  it('stays transparent until a frame is ready and hides during buffering', () => {
    const { container } = render(<div>
      <img src="poster.jpg" alt="Poster" />
      <InlineVideoPreview
        src="preview.mp4"
        onError={jest.fn()}
      />
    </div>);
    const poster = container.querySelector('img')!;
    const video = container.querySelector('video')!;

    expect(poster).not.toBeNull();
    expect(video.classList.contains('opacity-0')).toBe(true);

    fireEvent.loadedData(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
    expect(poster).not.toBeNull();

    fireEvent.waiting(video);
    expect(video.classList.contains('opacity-0')).toBe(true);
    expect(poster).not.toBeNull();
  });
});
