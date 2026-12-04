import useStickyNav from '@/app/useStickyNav';
import { fireEvent, renderHook } from '@testing-library/react';

describe('sticky navigation while scrolling', () => {
  const setup = () => {
    const nav = document.createElement('nav');
    Object.defineProperty(nav, 'clientHeight', { value: 60 });
    const ref = { current: nav };
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 1000);
    const render = jest.fn();
    function useMeasuredStickyNav() {
      render();
      return useStickyNav(ref);
    }
    const { result } = renderHook(useMeasuredStickyNav);
    const scrollTo = (top: number) => {
      scrollY.replaceValue(top);
      fireEvent.scroll(window);
    };

    return { render, result, scrollHeight, scrollTo };
  };

  afterEach(() => { jest.restoreAllMocks(); });

  it('skips layout reads and renders within the same downward state', () => {
    const { render, result, scrollHeight, scrollTo } = setup();
    scrollTo(60);
    expect(result.current.isNavVisible).toBe(true);
    scrollTo(61);
    expect(result.current.isNavVisible).toBe(false);
    expect(result.current.classNameStickyNav).not.toContain('transition-transform');
    scrollTo(121);
    expect(result.current.classNameStickyNav).toContain('transition-transform');
    const renderedAtThreshold = render.mock.calls.length;

    [180, 400, 450].forEach(scrollTo);

    expect(render).toHaveBeenCalledTimes(renderedAtThreshold);
    expect(scrollHeight).not.toHaveBeenCalled();
    scrollTo(440);
    expect(result.current.isNavVisible).toBe(true);
    expect(result.current.classNameStickyNav).toContain('transition-transform');
  });

  it('keeps the header hidden when the browser clamps scroll to a shorter page', () => {
    const { result, scrollHeight, scrollTo } = setup();
    scrollTo(800);
    scrollHeight.mockReturnValue(window.innerHeight + 700);
    scrollTo(700);

    expect(result.current.isNavVisible).toBe(false);
    expect(result.current.classNameStickyContainer).toContain('sticky');
  });
});
