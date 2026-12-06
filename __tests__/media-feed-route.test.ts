import {
  isMediaFeedRoute, rememberMediaFeedRoute, returnToMediaFeed,
} from '../src/media/feed-route';
import { getHeaderBackHref } from '../src/utility/back-navigation';

jest.mock('../src/app/path', () => ({ PATH_ROOT: '/' }));
jest.mock('../src/utility/back-navigation', () => ({ getHeaderBackHref: jest.fn() }));

describe('media feed return routes', () => {
  it('accepts the root and supported grid or full sort routes', () => {
    expect(isMediaFeedRoute('/')).toBe(true);
    expect(isMediaFeedRoute('/grid')).toBe(true);
    expect(isMediaFeedRoute('/grid/shuffle')).toBe(true);
    expect(isMediaFeedRoute(
      '/full/taken-at/ascending',
    )).toBe(true);
  });

  it('rejects detail paths, query strings, and external or traversal paths', () => {
    expect(isMediaFeedRoute('/12345?sort=shuffle')).toBe(false);
    expect(isMediaFeedRoute('/grid/shuffle?shuffle=abc')).toBe(false);
    expect(isMediaFeedRoute('/grid/../../admin')).toBe(false);
    expect(isMediaFeedRoute('https://example.com/grid')).toBe(false);
  });

  it('uses history to return to the same feed and keeps its existing scroll', () => {
    rememberMediaFeedRoute('/grid/shuffle');
    jest.mocked(getHeaderBackHref).mockReturnValue('/grid/shuffle');
    const router = { back: jest.fn(), replace: jest.fn() };
    returnToMediaFeed(router);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('returns to the remembered feed after navigating across detail pages', () => {
    rememberMediaFeedRoute('/full');
    jest.mocked(getHeaderBackHref).mockReturnValue('/000000012345');
    const router = { back: jest.fn(), replace: jest.fn() };
    returnToMediaFeed(router);
    expect(router.replace).toHaveBeenCalledWith('/full', { scroll: false });
    expect(router.back).not.toHaveBeenCalled();
  });
});
