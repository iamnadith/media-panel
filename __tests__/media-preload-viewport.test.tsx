import { render } from '@testing-library/react';
import { useRef } from 'react';
import useMediaPreload from '@/media/useMediaPreload';

it('marks an on-screen card visible as its batch enables observation', () => {
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(10, Number(this.dataset.top), 120, 80);
    });
  const originalObserver = globalThis.IntersectionObserver;
  // Hold observer notifications to make sure rendering can start without them.
  globalThis.IntersectionObserver = jest.fn(() => ({
    observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
  })) as unknown as typeof IntersectionObserver;

  function Card({ enabled, top }: { enabled: boolean, top: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const { isVisible } = useMediaPreload({
      ref, enabled, trackViewport: true, deferInitialMeasurement: true,
      measureInitialViewport: true,
    });
    return <div ref={ref} data-testid={top} data-top={top} data-visible={isVisible} />;
  }
  const cards = (enabled: boolean) => <>
    <Card enabled={enabled} top={10} />
    <Card enabled={enabled} top={3000} />
  </>;
  const view = render(cards(false));
  try {
    expect(view.getByTestId('10').dataset.visible).toBe('false');
    view.rerender(cards(true));
    expect(view.getByTestId('10').dataset.visible).toBe('true');
    expect(view.getByTestId('3000').dataset.visible).toBe('false');
  } finally {
    view.unmount();
    bounds.mockRestore();
    globalThis.IntersectionObserver = originalObserver;
  }
});
