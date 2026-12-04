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

export const getGridCardsNearViewport = (cardSelector: string, top: number, bottom: number) => {
  const groups = document.querySelectorAll(LAYOUT_GROUP_SELECTOR);
  if (!groups.length) { return Array.from(document.querySelectorAll<HTMLElement>(cardSelector)); }
  // Group bounds can rule out hundreds of cards without reading their layout.
  // Also include cards from grids that use a single layout, such as lightboxes.
  const cards = Array.from(document.querySelectorAll<HTMLElement>(
    `:is(${cardSelector}):not(${LAYOUT_GROUP_SELECTOR} *)`,
  ));
  groups.forEach(group => {
    const rect = group.getBoundingClientRect();
    if (rect.bottom > top && rect.top < bottom) {
      cards.push(...group.querySelectorAll<HTMLElement>(cardSelector));
    }
  });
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
