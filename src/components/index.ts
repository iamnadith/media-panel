import { GRID_ASPECT_RATIO } from '@/app/config';

export const GRID_GAP_CLASSNAME = GRID_ASPECT_RATIO === 0
  ? 'gap-(--media-grid-gap) [--media-grid-gap:var(--spacing)] sm:[--media-grid-gap:calc(var(--spacing)*2)]'
  : 'gap-(--media-grid-gap) [--media-grid-gap:calc(var(--spacing)*0.5)] sm:[--media-grid-gap:var(--spacing)]';

export const GRID_SPACE_CLASSNAME = GRID_ASPECT_RATIO === 0
  ? 'space-y-1 sm:space-y-2'
  : 'space-y-0.5 sm:space-y-1';
