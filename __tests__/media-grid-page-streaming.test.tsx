import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import MediaGridPageClient from '@/media/MediaGridPageClient';
import type { Media } from '@/media';
import type { MediaSetCategories } from '@/category';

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
jest.mock('../src/utility/useViewportHeight', () => ({ __esModule: true, default: () => 800 }));
jest.mock('../src/category/mobile', () => ({
  hasEnoughTopEntities: ({ tags }: MediaSetCategories) => tags.length > 0,
}));
jest.mock('../src/media/MediaGridContainer', () => ({
  __esModule: true,
  default: ({ photos, sidebar }: { photos: Media[], sidebar: ReactNode }) => <>
    <main>{photos.map(photo => photo.id)}</main>
    {sidebar}
  </>,
}));
jest.mock('../src/media/MediaGridSidebar', () => ({
  __esModule: true,
  default: ({ tags, aboutTextSafelyParsedHtml }: MediaSetCategories & { aboutTextSafelyParsedHtml: string }) =>
    <aside>{tags[0]?.tag}: {aboutTextSafelyParsedHtml}</aside>,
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
