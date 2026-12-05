import useMetaThemeColor from '@/utility/useMetaThemeColor';
import { useAppState } from '@/app/AppState';
import {
  ComponentProps,
  RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import Viewer from 'viewerjs';
import type ZoomControls from './ZoomControls';

export default function useImageZoomControls({
  refImageContainer,
  selectImageElement,
  isEnabled,
} : {
  refImageContainer: RefObject<HTMLElement | null>
} & Omit<ComponentProps<typeof ZoomControls>, 'ref' | 'children'>) {
  const viewerRef = useRef<Viewer | null>(null);
  const viewerImageRef = useRef<HTMLImageElement | null>(null);
  const themeResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [viewerContainer, setViewerContainer] = useState<HTMLDivElement | null>(null);

  const { setShouldRespondToKeyboardCommands } = useAppState();

  const [zoomLevel, setZoomLevel] = useState(1);

  const [colorLight, setColorLight] = useState<string>();

  useMetaThemeColor({ colorLight: isEnabled ? colorLight : undefined });

  const close = useCallback(() =>
    viewerRef.current?.hide(), []);

  const zoomTo = useCallback((zoomLevel = 1) =>
    viewerRef.current?.zoomTo(zoomLevel), []);

  const reset = useCallback(() => {
    setZoomLevel(1);
    viewerRef.current?.reset();
  }, []);

  const cancelThemeReset = useCallback(() => {
    if (themeResetRef.current !== null) {
      clearTimeout(themeResetRef.current);
      themeResetRef.current = null;
    }
  }, []);

  const destroyViewer = useCallback(() => {
    viewerRef.current?.destroy();
    viewerRef.current = null;
    viewerImageRef.current = null;
    cancelThemeReset();
  }, [cancelThemeReset]);

  useEffect(() => destroyViewer, [destroyViewer, isEnabled]);

  const getImage = useCallback(() => {
    const container = refImageContainer.current;
    return selectImageElement
      ? selectImageElement(container)
      : container?.querySelector('img');
  }, [refImageContainer, selectImageElement]);

  const showImage = useCallback((image: HTMLImageElement) => {
    if (viewerImageRef.current !== image) {
      destroyViewer();
      viewerImageRef.current = image;
      viewerRef.current = new Viewer(image, {
        navbar: false,
        title: false,
        toolbar: {
          zoomIn: 1,
          reset: 2,
          zoomOut: 3,
        },
        ready: ({ target }) => {
          setViewerContainer((target as any).viewer.viewer as HTMLDivElement);
        },
        url: (image: HTMLImageElement) => {
          // Addresses Safari bug where images don't load
          image.loading = 'eager';
          return image.src;
        },
        show: () => {
          cancelThemeReset();
          setShouldRespondToKeyboardCommands?.(false);
          setZoomLevel(1);
          setColorLight('#000');
        },
        hide: () => {
          // Optimizes Safari status bar animation
          themeResetRef.current = setTimeout(() => {
            themeResetRef.current = null;
            setColorLight(undefined);
          }, 300);
        },
        hidden: () => {
          setShouldRespondToKeyboardCommands?.(true);
        },
        zoom: ({ detail: { ratio } }) => {
          setZoomLevel(ratio);
        },
      });
    }
    viewerRef.current?.show();
  }, [cancelThemeReset, destroyViewer, setShouldRespondToKeyboardCommands]);

  const open = useCallback(() => {
    if (!isEnabled) { return; }
    const image = getImage();
    if (image) { showImage(image); }
  }, [getImage, isEnabled, showImage]);

  const openFromImage = useCallback((target: EventTarget) => {
    // Viewer handles clicks on the image after the first open.
    if (target instanceof HTMLImageElement && target !== viewerImageRef.current) {
      if (isEnabled && target === getImage()) { showImage(target); }
    }
  }, [getImage, isEnabled, showImage]);

  return {
    open,
    openFromImage,
    close,
    reset,
    zoomTo,
    zoomLevel,
    viewerContainer,
  };
}
