import clsx from 'clsx/lite';
import { ReactNode, RefObject, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import useMetaThemeColor from '@/utility/useMetaThemeColor';
import useImageZoomControls from './useImageZoomControls';
import { RiCollapseDiagonalLine, RiExpandDiagonalLine } from 'react-icons/ri';

export type ZoomControlsRef = {
  open: () => void
  zoomTo: (zoomLevel?: number) => void
}

function ZoomThemeColor({ colorLight }: { colorLight: string }) {
  useMetaThemeColor({ colorLight });
  return null;
}

export default function ZoomControls({
  ref,
  children,
  ...props
}: {
  ref?: RefObject<ZoomControlsRef | null>
  children: ReactNode
  selectImageElement?: (container: HTMLElement | null) =>
    HTMLImageElement | null
  isEnabled?: boolean
  onKeyboardCommandsChange?: (enabled: boolean) => void
}) {
  const refImageContainer = useRef<HTMLDivElement>(null);

  const {
    open,
    openFromImage,
    warmViewer,
    reset,
    zoomTo,
    zoomLevel,
    viewerContainer,
    colorLight,
  } = useImageZoomControls({
    refImageContainer,
    ...props,
  });

  useEffect(() => {
    if (ref) { ref.current = { open, zoomTo }; }
  }, [ref, open, zoomTo]);

  const shouldZoomTo2x = zoomLevel !== 2;

  const button = 
    <button
      type="button"
      className={clsx(
        'fixed top-[20px] right-[70px]',
        'size-10 items-center justify-center',
        'rounded-full border-none',
        'text-white bg-black/50 hover:bg-black/85',
      )}
      onClick={() => shouldZoomTo2x ? zoomTo(2) : reset()}
    >
      {shouldZoomTo2x
        ? <RiCollapseDiagonalLine className="shrink-0" size={20} />
        : <RiExpandDiagonalLine className="shrink-0" size={20} />}
    </button>;

  return (
    <div
      ref={refImageContainer}
      className={clsx('h-full', props.isEnabled && 'cursor-zoom-in')}
      onPointerEnter={props.isEnabled ? event => {
        if (event.pointerType === 'mouse') { warmViewer(); }
      } : undefined}
      onClick={props.isEnabled ? event => openFromImage(event.target) : undefined}
    >
      {children}
      {props.isEnabled && colorLight && <ZoomThemeColor colorLight={colorLight} />}
      {props.isEnabled && viewerContainer?.isConnected
        ? createPortal(button, viewerContainer)
        : null}
    </div>
  );
}
