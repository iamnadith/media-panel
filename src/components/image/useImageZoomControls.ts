import {
  ComponentProps,
  RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type Viewer from 'viewerjs';
import type ZoomControls from './ZoomControls';

let viewerConstructor: typeof Viewer | undefined;
let viewerImport: Promise<typeof Viewer> | undefined;
const loadViewer = () => viewerImport ??= import('./photo-viewer').then(({ default: Viewer }) => {
  viewerConstructor = Viewer;
  return Viewer;
}).catch(error => {
  viewerImport = undefined;
  throw error;
});

export default function useImageZoomControls({
  refImageContainer,
  selectImageElement,
  isEnabled,
  onKeyboardCommandsChange,
} : {
  refImageContainer: RefObject<HTMLElement | null>
} & Omit<ComponentProps<typeof ZoomControls>, 'ref' | 'children'>) {
  const viewerRef = useRef<Viewer | null>(null);
  const viewerImageRef = useRef<HTMLImageElement | null>(null);
  const pendingOpen = useRef<HTMLImageElement | null>(null);
  const themeResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [viewerContainer, setViewerContainer] = useState<HTMLDivElement | null>(null);

  const [zoomLevel, setZoomLevel] = useState(1);

  const [colorLight, setColorLight] = useState<string>();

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

  useEffect(() => () => {
    pendingOpen.current = null;
    destroyViewer();
  }, [destroyViewer, isEnabled]);

  const getImage = useCallback(() => {
    const container = refImageContainer.current;
    return selectImageElement
      ? selectImageElement(container)
      : container?.querySelector('img');
  }, [refImageContainer, selectImageElement]);

  const showImage = useCallback((image: HTMLImageElement, ViewerClass: typeof Viewer) => {
    if (viewerImageRef.current !== image) {
      destroyViewer();
      viewerImageRef.current = image;
      viewerRef.current = new ViewerClass(image, {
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
          onKeyboardCommandsChange?.(false);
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
          onKeyboardCommandsChange?.(true);
        },
        zoom: ({ detail: { ratio } }) => {
          setZoomLevel(ratio);
        },
      });
    }
    viewerRef.current?.show();
  }, [cancelThemeReset, destroyViewer, onKeyboardCommandsChange]);

  const requestOpen = useCallback((image: HTMLImageElement) => {
    if (viewerConstructor) {
      showImage(image, viewerConstructor);
      return;
    }
    if (pendingOpen.current === image) { return; }
    pendingOpen.current = image;
    void loadViewer().then(Viewer => {
      if (pendingOpen.current !== image) { return; }
      pendingOpen.current = null;
      if (image.isConnected && image === getImage()) { showImage(image, Viewer); }
    }, () => {
      if (pendingOpen.current === image) { pendingOpen.current = null; }
    });
  }, [getImage, showImage]);

  const open = useCallback(() => {
    if (!isEnabled) { return; }
    const image = getImage();
    if (image) { requestOpen(image); }
  }, [getImage, isEnabled, requestOpen]);

  const openFromImage = useCallback((target: EventTarget) => {
    // Viewer handles clicks on the image after the first open.
    if (target instanceof HTMLImageElement && target !== viewerImageRef.current) {
      if (isEnabled && target === getImage()) { requestOpen(target); }
    }
  }, [getImage, isEnabled, requestOpen]);

  return {
    open,
    openFromImage,
    warmViewer: () => { void loadViewer().catch(() => undefined); },
    reset,
    zoomTo,
    zoomLevel,
    viewerContainer,
    colorLight,
  };
}
