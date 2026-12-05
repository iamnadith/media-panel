import type { Media } from '.';

// Each group ends on a row boundary at every grid breakpoint (2–6 columns).
export const GRID_LAYOUT_GROUP_SIZE = 120;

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
