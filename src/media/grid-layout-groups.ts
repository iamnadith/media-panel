import type { Media } from '.';

// Each group ends on a row boundary at every grid breakpoint (2–6 columns).
export const GRID_LAYOUT_GROUP_SIZE = 120;

// Offscreen links can fill a grid cell directly. Interactive cards keep
// their outer tile so the entrance transform is separate from the card.
export const getGridCardTile = (card: HTMLElement) => {
  const parent = card.parentElement;
  return parent?.hasAttribute('data-media-grid-layout-group') ? card : parent;
};

export const getDormantGridGroupLayout = (group: HTMLElement) => {
  if (!group.matches('.media-grid-dormant-group[data-media-grid-complete-group]')) {
    return undefined;
  }
  const style = window.getComputedStyle(group);
  const columns = Number(style.getPropertyValue('--media-grid-columns'));
  const gap = Number.parseFloat(style.rowGap);
  const rows = GRID_LAYOUT_GROUP_SIZE / columns;
  if (style.contentVisibility !== 'auto' || columns <= 0 ||
      !Number.isInteger(rows) || !Number.isFinite(gap)) { return undefined; }

  const rect = group.getBoundingClientRect();
  return rect.height > 0
    ? { rect, columns, gap, rowPitch: (rect.height + gap) / rows }
    : undefined;
};

export const getGridLayoutGroups = (
  photos: Media[],
  previous: Media[][] = [],
  unchangedPrefixLength = 0,
) => {
  const completePrefix = Math.floor(unchangedPrefixLength / GRID_LAYOUT_GROUP_SIZE);
  const groups = previous.slice(0, completePrefix);
  for (let start = groups.length * GRID_LAYOUT_GROUP_SIZE; start < photos.length; start += GRID_LAYOUT_GROUP_SIZE) {
    const oldGroup = previous[start / GRID_LAYOUT_GROUP_SIZE];
    const end = Math.min(start + GRID_LAYOUT_GROUP_SIZE, photos.length);
    groups.push(oldGroup?.length === end - start &&
      oldGroup.every((photo, index) => photo === photos[start + index])
      ? oldGroup
      : photos.slice(start, end));
  }
  return groups;
};
