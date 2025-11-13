// Lightweight singleton to ensure only one primary video plays at a time
// and to coordinate Picture-in-Picture across videos.

export type PlayOptions = {
  preferPiP?: boolean;
};

class VideoPlaybackManagerImpl {
  private currentVideo?: HTMLVideoElement;
  private pipWindow: Window | null = null;
  private pipVideo: HTMLVideoElement | null = null;
  private wasPlayingBeforePiP = false;

  isPiPEnabled(): boolean {
    try {
      return !!(document as any).pictureInPictureEnabled ||
        ('webkitSupportsPresentationMode' in (HTMLVideoElement.prototype as any));
    } catch {
      return false;
    }
  }

  private supportsDocumentPiP(): boolean {
    try {
      return typeof (document as any).documentPictureInPicture?.requestWindow === 'function';
    } catch { return false; }
  }

  isPiPActive(): boolean {
    try {
      return Boolean((document as any).pictureInPictureElement);
    } catch {
      return false;
    }
  }

  async exitPiP(): Promise<void> {
    try {
      if (this.pipWindow) {
        try { this.pipWindow.close(); } catch {}
        this.pipWindow = null;
        this.pipVideo = null;
      }
      if ((document as any).pictureInPictureElement) {
        await (document as any).exitPictureInPicture?.();
      }
    } catch {
      // ignore
    }
  }

  private async requestPiP(video: HTMLVideoElement): Promise<void> {
    const v = video as any;
    try {
      // Prefer Document PiP if available; it allows full control and captions overlay
      if (this.supportsDocumentPiP()) {
        const dpi = (document as any).documentPictureInPicture;
        // Attempt to size roughly like the source element
        const rect = video.getBoundingClientRect?.();
        const width = Math.max(320, Math.round(rect?.width || 640));
        const height = Math.max(180, Math.round(rect?.height || 360));
        const pipWin: Window = await dpi.requestWindow({ width, height });
        this.pipWindow = pipWin;

        // Basic styles
        const doc = pipWin.document;
        doc.body.style.margin = '0';
        doc.body.style.background = 'black';
        const pipVid = doc.createElement('video');
        pipVid.style.width = '100%';
        pipVid.style.height = '100%';
        pipVid.style.objectFit = 'contain';
        pipVid.playsInline = true;
        pipVid.controls = false; // Keep window clean; use original page controls
        pipVid.crossOrigin = 'anonymous';

        // Use the same source URL (currentSrc so we get preview/full appropriately)
        try { pipVid.src = (video.currentSrc || video.src); } catch { pipVid.src = video.src; }

        // Clone <track> elements so captions can render in PiP window
        const tracks: NodeListOf<HTMLTrackElement> = (video.querySelectorAll('track') as any) || [];
        tracks.forEach((t) => {
          const nt = doc.createElement('track');
          nt.kind = t.kind as any;
          nt.src = t.src;
          if (t.srclang) { nt.srclang = t.srclang; }
          if (t.label) { nt.label = t.label; }
          if (t.default) { nt.default = true; }
          pipVid.appendChild(nt);
        });

        this.wasPlayingBeforePiP = !video.paused && !video.ended;
        // Sync current time
        try { pipVid.currentTime = video.currentTime || 0; } catch {}
        // Mute original and play PiP video to avoid double audio
        try { video.muted = true; } catch {}
        // Apply initial track selection based on source element state
        try {
          const srcTracks: any = (video as any).textTracks as any;
          let activeIndex = 0;
          let captionsOn = false;
          const count = srcTracks?.length ?? 0;
          for (let i = 0; i < count; i++) {
            if (srcTracks[i] && srcTracks[i].mode === 'showing') { activeIndex = i; captionsOn = true; break; }
          }
          const pvTracks: any = (pipVid as any).textTracks as any;
          const pvCount = pvTracks?.length ?? 0;
          for (let i = 0; i < pvCount; i++) {
            pvTracks[i].mode = captionsOn && i === activeIndex ? 'showing' : 'hidden';
          }
          const trackEls = pipVid.querySelectorAll('track');
          for (let i = 0; i < trackEls.length; i++) {
            const el = trackEls[i] as HTMLTrackElement;
            if (captionsOn && i === activeIndex) { el.setAttribute('default', ''); }
            else { el.removeAttribute('default'); }
          }
        } catch { /* ignore */ }
        try { await pipVid.play(); } catch {}

        // Keep reference for later sync
        this.pipVideo = pipVid as any;
        doc.body.appendChild(pipVid);

        // When the PiP window closes, restore playback/time and unmute original
        pipWin.addEventListener('unload', () => {
          try {
            if (this.currentVideo) {
              const t = (this.pipVideo?.currentTime ?? undefined);
              if (typeof t === 'number') { try { this.currentVideo.currentTime = t; } catch {} }
              try { this.currentVideo.muted = false; } catch {}
              if (this.wasPlayingBeforePiP) { this.currentVideo.play?.().catch(() => {}); }
            }
          } catch {}
          this.pipWindow = null;
          this.pipVideo = null;
        }, { once: true });
        return;
      }

      if ('requestPictureInPicture' in v) {
        await v.requestPictureInPicture();
        v.play?.().catch(() => {});
        return;
      }
      if ('webkitSupportsPresentationMode' in v && v.webkitSupportsPresentationMode('picture-in-picture')) {
        v.webkitSetPresentationMode('picture-in-picture');
      }
    } catch {
      // ignore
    }
  }

  private pauseVideo(video?: HTMLVideoElement) {
    try {
      video?.pause?.();
    } catch {
      // ignore
    }
  }

  async requestPlay(video: HTMLVideoElement, opts: PlayOptions = {}): Promise<void> {
    const wasPiPActive = this.isPiPActive();
    if (this.currentVideo && this.currentVideo !== video) {
      // Stop previously managed video and exit PiP if it had it
      await this.exitPiP();
      this.pauseVideo(this.currentVideo);
    }
    this.currentVideo = video;
    try { await video.play(); } catch { /* ignore */ }

    if (opts.preferPiP || wasPiPActive) {
      if (this.isPiPEnabled() || this.supportsDocumentPiP()) {
        await this.requestPiP(video);
      }
    }
  }

  async togglePiP(video: HTMLVideoElement): Promise<void> {
    // Ensure this video is the current one
    if (this.currentVideo && this.currentVideo !== video) {
      this.pauseVideo(this.currentVideo);
    }
    this.currentVideo = video;

    if (this.pipWindow || (document as any).pictureInPictureElement) {
      await this.exitPiP();
      return;
    }
    if (this.isPiPEnabled() || this.supportsDocumentPiP()) {
      await this.requestPiP(video);
    }
  }

  // Keep PiP text tracks in sync with source (for Document PiP)
  syncTextTracksFrom(video: HTMLVideoElement, captionsOn: boolean, activeIndex: number) {
    try {
      // Standard PiP shares textTracks; nothing to do.
      if (!this.pipWindow || !this.pipVideo) { return; }
      const pv = this.pipVideo as any;
      const tracks: TextTrackList = pv.textTracks as any;
      const count = tracks?.length ?? 0;
      for (let i = 0; i < count; i++) {
        const t = tracks[i];
        if (!t) { continue; }
        (t as any).mode = captionsOn && i === activeIndex ? 'showing' : 'hidden';
      }
      // Sync default attributes as well
      const trackEls = pv.querySelectorAll('track');
      for (let i = 0; i < trackEls.length; i++) {
        const el = trackEls[i] as HTMLTrackElement;
        if (captionsOn && i === activeIndex) { el.setAttribute('default', ''); }
        else { el.removeAttribute('default'); }
      }
    } catch { /* ignore */ }
  }
}

export const VideoPlaybackManager = new VideoPlaybackManagerImpl();
