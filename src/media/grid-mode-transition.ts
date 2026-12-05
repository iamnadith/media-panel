export type GridModeCardRect = {
  left: number
  top: number
  width: number
  height: number
}

export type GridModeCardTransition = {
  transform: string
  x: number
  y: number
  scaleX: number
  scaleY: number
}

const LAYOUT_GROUP_SELECTOR = '[data-media-grid-layout-group]';

export const getUntransformedLayoutTop = (element: HTMLElement | null) => {
  let top = 0;
  let current = element;
  while (current) {
    top += current.offsetTop;
    current = current.offsetParent as HTMLElement | null;
  }
  return top;
};

export const getGridCardsNearViewport = (
  cardSelector: string,
  top: number,
  bottom: number,
  groupBounds = new Map<HTMLElement, DOMRect>(),
) => {
  const groups = document.querySelectorAll<HTMLElement>(LAYOUT_GROUP_SELECTOR);
  if (!groups.length) { return Array.from(document.querySelectorAll<HTMLElement>(cardSelector)); }
  // Group bounds can rule out hundreds of cards without reading their layout.
  // Also include cards from grids that use a single layout, such as lightboxes.
  const cards = Array.from(document.querySelectorAll<HTMLElement>(
    `:is(${cardSelector}):not(${LAYOUT_GROUP_SELECTOR} *)`,
  ));
  const groupsByGrid = new Map<HTMLElement, HTMLElement[]>();
  for (const group of groups) {
    const grid = group.parentElement;
    if (!grid) { continue; }
    const gridGroups = groupsByGrid.get(grid);
    if (gridGroups) { gridGroups.push(group); }
    else { groupsByGrid.set(grid, [group]); }
  }
  const visibleGroups = new Set<HTMLElement>();
  for (const gridGroups of groupsByGrid.values()) {
    // MediaGrid stacks these sibling groups top to bottom. Locate the first
    // overlapping group without measuring the full catalog during navigation.
    const rectAt = (index: number) => {
      const group = gridGroups[index];
      const measured = groupBounds.get(group);
      if (measured) { return measured; }
      const rect = group.getBoundingClientRect();
      groupBounds.set(group, rect);
      return rect;
    };
    let start = 0;
    let end = gridGroups.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (rectAt(middle).bottom <= top) { start = middle + 1; }
      else { end = middle; }
    }
    for (let index = start; index < gridGroups.length; index++) {
      if (rectAt(index).top >= bottom) { break; }
      visibleGroups.add(gridGroups[index]);
    }
  }
  for (const group of groups) {
    if (visibleGroups.has(group)) {
      cards.push(...group.querySelectorAll<HTMLElement>(cardSelector));
    }
  }
  return cards;
};

const isNearlyEqual = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * Invert a card's committed layout back to its previous visual rectangle.
 * The browser can then animate this transform to identity without ever
 * painting the intermediate new layout first.
 */
export const getGridModeCardTransition = (
  previous: GridModeCardRect,
  next: GridModeCardRect,
): GridModeCardTransition | undefined => {
  if (next.width <= 0 || next.height <= 0) { return undefined; }
  const x = previous.left - next.left;
  const y = previous.top - next.top;
  const scaleX = previous.width / next.width;
  const scaleY = previous.height / next.height;
  if (
    Math.abs(x) < 0.5 &&
    Math.abs(y) < 0.5 &&
    isNearlyEqual(scaleX, 1) &&
    isNearlyEqual(scaleY, 1)
  ) { return undefined; }
  return {
    x,
    y,
    scaleX,
    scaleY,
    transform: `translate3d(${x}px, ${y}px, 0) scale(${scaleX}, ${scaleY})`,
  };
};
