import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import MediaGridPageClient from '@/media/MediaGridPageClient';
import type { Media } from '@/media';
import type { MediaSetCategories } from '@/category';

const mockGridRender = jest.fn();

jest.mock('../src/app/path', () => ({ PATH_GRID_INFERRED: '/grid' }));
jest.mock('../src/app/config', () => ({ SHOW_CATEGORIES_ON_MOBILE: true }));
jest.mock('../src/components/MaskedScroll', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('../src/components/AnimateItems', () => ({
  __esModule: true,
  default: ({ items }: { items: ReactNode[] }) => <div>{items}</div>,
}));
jest.mock('../src/category/mobile', () => ({
  hasEnoughTopEntities: ({ tags }: MediaSetCategories) => tags.length > 0,
}));
jest.mock('../src/media/MediaGridContainer', () => ({
  __esModule: true,
  default: ({ photos, sidebar }: { photos: Media[], sidebar: ReactNode }) => {
    mockGridRender();
    return <><main>{photos.map(photo => photo.id)}</main>{sidebar}</>;
  },
}));
jest.mock('../src/media/MediaGridSidebar', () => ({
  __esModule: true,
  default: ({ tags, aboutTextSafelyParsedHtml, containerHeight }: MediaSetCategories & {
    aboutTextSafelyParsedHtml: string
    containerHeight: number
  }) => <aside data-height={containerHeight}>{tags[0]?.tag}: {aboutTextSafelyParsedHtml}</aside>,
}));
jest.mock('../src/media/TopMediaEntities', () => ({
  __esModule: true,
  default: ({ tags }: MediaSetCategories) => <nav>{tags[0]?.tag}</nav>,
}));

it.each([true, false])('keeps the first grid cards mounted while category data streams (mobile links: %s)', async hasTags => {
  let resolveCategories!: (data: MediaSetCategories) => void;
  const categoryData = new Promise<MediaSetCategories>(resolve => { resolveCategories = resolve; });
  await act(async () => {
    render(<MediaGridPageClient
      photos={[{ id: 'first-card' } as Media]}
      photosCount={1}
      photosCountWithExcludes={1}
      sortBy="takenAt"
      sortWithPriority={false}
      categoryData={categoryData}
      aboutTextSafelyParsedHtml="About this grid"
    />);
  });

  const grid = screen.getByText('first-card');
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('complementary')).toBeNull();

  await act(async () => {
    resolveCategories({ tags: hasTags ? [{ tag: 'landscape' }] : [] } as MediaSetCategories);
  });

  expect(screen.getByText('first-card')).toBe(grid);
  expect((await screen.findByRole('complementary')).textContent).toContain('About this grid');
  expect(Boolean(screen.queryByRole('navigation'))).toBe(hasTags);
});

it('updates the sidebar for viewport height changes without rerendering the media feed', async () => {
  const previous = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  const viewport = Object.assign(new EventTarget(), { height: 800 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  try {
    let resolveCategories!: (data: MediaSetCategories) => void;
    const categoryData = new Promise<MediaSetCategories>(resolve => { resolveCategories = resolve; });
    const view = await act(async () => render(<MediaGridPageClient
      photos={[{ id: 'first-card' } as Media]}
      photosCount={1}
      photosCountWithExcludes={1}
      sortBy="takenAt"
      sortWithPriority={false}
      categoryData={categoryData}
    />));
    await act(async () => { resolveCategories({ tags: [] } as unknown as MediaSetCategories); });
    await waitFor(() => expect(screen.getByRole('complementary').dataset.height).toBe('800'));
    mockGridRender.mockClear();

    viewport.height = 720;
    viewport.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(screen.getByRole('complementary').dataset.height).toBe('720'));
    expect(mockGridRender).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    if (previous) { Object.defineProperty(window, 'visualViewport', previous); }
    else { Reflect.deleteProperty(window, 'visualViewport'); }
  }
});
