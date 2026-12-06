import { render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { getCountsForCategoriesCachedAction } from '@/category/actions';
import useCategoryCounts from '@/category/useCategoryCounts';

jest.mock('../src/camera', () => ({}));
jest.mock('../src/lens', () => ({}));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({ hasLoadedWithAnimations: true }) }));
jest.mock('../src/category/actions', () => ({
  getCountsForCategoriesCachedAction: jest.fn(async () => ({ recents: { count: 12 } })),
}));

function CategoryLink({ label, supplied }: { label: string, supplied?: number }) {
  const { recentsCount } = useCategoryCounts(supplied == null);
  return <output>{label}: {supplied ?? recentsCount}</output>;
}

it('requests counts only for links that need them and reuses them when more links mount', async () => {
  const configuration = { provider: () => new Map(), dedupingInterval: 0 };
  const links = (showMissing: boolean, showAnother = false) => <SWRConfig value={configuration}>
    <CategoryLink label="supplied" supplied={0} />
    {showMissing && <CategoryLink label="first" />}
    {showAnother && <CategoryLink label="second" />}
  </SWRConfig>;
  const view = render(links(false));
  expect(screen.getByText('supplied: 0')).toBeTruthy();
  expect(getCountsForCategoriesCachedAction).not.toHaveBeenCalled();

  view.rerender(links(true));
  expect(await screen.findByText('first: 12')).toBeTruthy();
  view.rerender(links(true, true));
  expect(screen.getByText('second: 12')).toBeTruthy();
  expect(getCountsForCategoriesCachedAction).toHaveBeenCalledTimes(1);
});
