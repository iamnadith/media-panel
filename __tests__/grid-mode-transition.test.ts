import { getGridCardsNearViewport, getGridModeCardTransition } from '@/media/grid-mode-transition';

it('measures only nearby groups across multiple grids and keeps standalone cards', () => {
  const container = document.body.appendChild(document.createElement('main'));
  const flatGrid = container.appendChild(document.createElement('div'));
  flatGrid.dataset.mediaGridLayout = 'flat';
  const standalone = flatGrid.appendChild(document.createElement('a'));
  standalone.dataset.testCard = 'standalone';
  const makeGrid = (count: number, initialTop: number) => {
    const grid = container.appendChild(document.createElement('div'));
    grid.dataset.mediaGridLayout = 'grouped';
    return Array.from({ length: count }, (_, index) => {
      const group = grid.appendChild(document.createElement('div'));
      group.dataset.mediaGridLayoutGroup = '';
      const card = group.appendChild(document.createElement('a'));
      card.dataset.testCard = String(index);
      const measure = jest.fn(() => new DOMRect(0, initialTop + index * 100, 100, 100));
      group.getBoundingClientRect = measure;
      return { card, measure, group };
    });
  };
  const documentQueries = jest.spyOn(document, 'querySelectorAll');
  try {
    const longGrid = makeGrid(100, -6000);
    const shortGrid = makeGrid(2, 50);
    const offscreenQueries = jest.spyOn(longGrid[50].group, 'querySelectorAll');
    expect(getGridCardsNearViewport('[data-test-card]', 0, 150)).toEqual([
      standalone, longGrid[60].card, longGrid[61].card, shortGrid[0].card,
    ]);
    const measuredGroups = longGrid.filter(group => group.measure.mock.calls.length);
    expect(measuredGroups.length).toBeLessThan(12);
    expect(documentQueries.mock.calls).toEqual([['[data-media-grid-layout]']]);
    expect(offscreenQueries).not.toHaveBeenCalled();
  } finally {
    documentQueries.mockRestore();
    container.remove();
  }
});

describe('grid mode card transition', () => {
  it('inverts both position and size into the previous rectangle', () => {
    expect(getGridModeCardTransition(
      { left: 12, top: 100, width: 180, height: 120 },
      { left: 30, top: 84, width: 240, height: 135 },
    )).toEqual({
      x: -18,
      y: 16,
      scaleX: 0.75,
      scaleY: 120 / 135,
      transform: `translate3d(-18px, 16px, 0) scale(0.75, ${120 / 135})`,
    });
  });

  it('skips cards whose visual rectangle is already unchanged', () => {
    expect(getGridModeCardTransition(
      { left: 10, top: 20, width: 200, height: 120 },
      { left: 10.2, top: 19.8, width: 200, height: 120 },
    )).toBeUndefined();
  });

  it('does not animate invalid collapsed layouts', () => {
    expect(getGridModeCardTransition(
      { left: 0, top: 0, width: 100, height: 100 },
      { left: 0, top: 0, width: 0, height: 100 },
    )).toBeUndefined();
  });
});
