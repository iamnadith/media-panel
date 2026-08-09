'use client';

import { Media } from '.';
import { MediaSetCategory } from '../category';
import MediaMedium from './MediaMedium';
import { clsx } from 'clsx/lite';
import AnimateItems from '@/components/AnimateItems';
import { GRID_ASPECT_RATIO } from '@/app/config';
import { useAppState } from '@/app/AppState';
import SelectTileOverlay from '@/components/SelectTileOverlay';
import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { GRID_GAP_CLASSNAME } from '@/components';
import { useSelectMediaState } from '@/admin/select/SelectMediaState';
import { DATA_KEY_MEDIA_GRID } from '@/admin/select/SelectMediaProvider';

const WIDE_GRID_ASPECT_RATIO = 16 / 9;
const SMART_PREVIEW_ACTIVATION_EVENT = 'media-grid-smart-preview-activation';

export default function MediaGrid({
  photos,
  selectedMedia,
  prioritizeInitialMedia,
  className,
  classNameMedia,
  animate = true,
  canStart,
  animateOnFirstLoadOnly,
  staggerOnFirstLoadOnly = true,
  additionalTile,
  small,
  selectable = true,
  onLastMediaVisible,
  onAnimationComplete,
  ...categories
}: {
  photos: Media[]
  selectedMedia?: Media
  prioritizeInitialMedia?: boolean
  className?: string
  classNameMedia?: string
  animate?: boolean
  canStart?: boolean
  animateOnFirstLoadOnly?: boolean
  staggerOnFirstLoadOnly?: boolean
  additionalTile?: ReactNode
  small?: boolean
  selectable?: boolean
  onLastMediaVisible?: () => void
  onAnimationComplete?: () => void
} & MediaSetCategory) {
  const {
    isGridHighDensity,
    isWideGrid,
    videoPreviewMode = 'smart',
    supportsHover,
  } = useAppState();
  const [smartPreviewIds, setSmartPreviewIds] = useState<Set<string>>(new Set());
  const smartGridId = useId();
  const interactionFrames = useRef<number[]>([]);
  useEffect(() => {
    const clearPreviousGrid = (event: Event) => {
      const activeGridId = (event as CustomEvent<string>).detail;
      if (activeGridId !== smartGridId) {
        setSmartPreviewIds(current => current.size === 0 ? current : new Set());
      }
    };
    window.addEventListener(SMART_PREVIEW_ACTIVATION_EVENT, clearPreviousGrid);
    return () => window.removeEventListener(
      SMART_PREVIEW_ACTIVATION_EVENT,
      clearPreviousGrid,
    );
  }, [smartGridId]);
  useEffect(() => () => {
    interactionFrames.current.forEach(frame => cancelAnimationFrame(frame));
  }, []);
  const activateTouchedRows = (target: EventTarget | null, grid: HTMLDivElement) => {
    if (supportsHover || videoPreviewMode !== 'smart') { return; }
    const card = (target as HTMLElement | null)?.closest<HTMLElement>('[data-preview-id]');
    if (!card) { return; }
    const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-preview-id]'));
    // Cards are nested in individual animation wrappers, so offsetTop is
    // local to different parents and cannot identify grid rows. Group by the
    // actual viewport Y position instead, rounded to absorb sub-pixel layout.
    const getRowTop = (item: HTMLElement) =>
      Math.round(item.getBoundingClientRect().top);
    const activeTop = getRowTop(card);
    const rowTops = [...new Set(cards.map(getRowTop))].sort((a, b) => a - b);
    const rowIndex = rowTops.indexOf(activeTop);
    const allowed = new Set(rowTops.slice(Math.max(0, rowIndex - 1), rowIndex + 2));
    window.dispatchEvent(new CustomEvent(SMART_PREVIEW_ACTIVATION_EVENT, {
      detail: smartGridId,
    }));
    const nextIds = new Set(cards.filter(item => allowed.has(getRowTop(item)))
      .map(item => item.dataset.previewId!).filter(Boolean));
    setSmartPreviewIds(current => (
      current.size === nextIds.size && [...current].every(id => nextIds.has(id))
    ) ? current : nextIds);
  };
  const startTouchedRowsInteraction = (
    target: EventTarget | null,
    grid: HTMLDivElement,
  ) => {
    if (supportsHover || videoPreviewMode !== 'smart') { return; }
    // A touch inside the currently active rows is still a new interaction.
    // Clear the old set first so its previews stop, then center a fresh set on
    // the newly touched card on the next frame.
    setSmartPreviewIds(current => current.size === 0 ? current : new Set());
    interactionFrames.current.forEach(frame => cancelAnimationFrame(frame));
    const firstFrame = window.requestAnimationFrame(() => {
      const secondFrame = window.requestAnimationFrame(() => {
        interactionFrames.current = [];
        activateTouchedRows(target, grid);
      });
      interactionFrames.current = [secondFrame];
    });
    interactionFrames.current = [firstFrame];
  };

  const {
    isSelectingMedia,
    selectedMediaIds,
    setSelectedMediaIds,
  } = useSelectMediaState();

  return (
    <div
      {...{ [DATA_KEY_MEDIA_GRID]: selectable, className }}
    >
      <AnimateItems
        onPointerDown={event => startTouchedRowsInteraction(
          event.target,
          event.currentTarget,
        )}
        onPointerMove={event => event.pointerType === 'touch' && activateTouchedRows(
          document.elementFromPoint(event.clientX, event.clientY),
          event.currentTarget,
        )}
        className={clsx(
          'grid',
          GRID_GAP_CLASSNAME,
          small
            ? 'grid-cols-3 xs:grid-cols-6'
            : isWideGrid
              ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
              : isGridHighDensity
                ? 'grid-cols-2 xs:grid-cols-4 lg:grid-cols-6'
                : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-3 lg:grid-cols-4',
          'items-center',
        )}
        type={animate === false ? 'none' : undefined}
        canStart={canStart}
        duration={0.7}
        staggerDelay={0.04}
        distanceOffset={40}
        animateOnFirstLoadOnly={animateOnFirstLoadOnly}
        staggerOnFirstLoadOnly={staggerOnFirstLoadOnly}
        onAnimationComplete={onAnimationComplete}
        items={photos.map((photo, index) => {
          const isSelected = selectedMediaIds?.includes(photo.id) ?? false;
          return <div
            key={photo.id}
            data-preview-id={photo.id}
            className={clsx(
              'flex relative overflow-hidden',
              'group',
            )}
            style={{
              ...(
                (isWideGrid ? WIDE_GRID_ASPECT_RATIO : GRID_ASPECT_RATIO) !== 0
              ) && {
                aspectRatio: isWideGrid
                  ? WIDE_GRID_ASPECT_RATIO
                  : GRID_ASPECT_RATIO,
              },
            }}
          >
            <MediaMedium
              className={clsx(
                'flex w-full h-full',
                // Prevent photo navigation when selecting
                isSelectingMedia && 'pointer-events-none',
                classNameMedia,
              )}
              {...{
                photo,
                ...categories,
                selected: photo.id === selectedMedia?.id,
                priority: prioritizeInitialMedia ? index < 2 : undefined,
                onVisible: index === photos.length - 1
                  ? onLastMediaVisible
                  : undefined,
                autoPreviewEnabled: videoPreviewMode === 'all' ||
                  (videoPreviewMode === 'smart' && smartPreviewIds.has(photo.id)),
                hoverPreviewEnabled: videoPreviewMode !== 'all',
              }}
            />
            {isSelectingMedia &&
              <SelectTileOverlay
                isSelected={isSelected}
                onSelectChange={() => setSelectedMediaIds?.(isSelected
                  ? (selectedMediaIds ?? []).filter(id => id !== photo.id)
                  : (selectedMediaIds ?? []).concat(photo.id),
                )}
              />}
          </div>;
        }).concat(additionalTile ? <>{additionalTile}</> : [])}
        itemKeys={photos.map(photo => photo.id)
          .concat(additionalTile ? ['more'] : [])}
      />
    </div>
  );
};
