// Lightweight singleton to ensure only one primary video plays at a time
// and to coordinate Picture-in-Picture across videos.

export type PlayOptions = {
  preferPiP?: boolean;
};

class VideoPlaybackManagerImpl {
  private currentVideo?: HTMLVideoElement;

  isPiPEnabled(): boolean {
    try {
      return !!(document as any).pictureInPictureEnabled ||
        ('webkitSupportsPresentationMode' in (HTMLVideoElement.prototype as any));
    } catch {
      return false;
    }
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
      if (this.isPiPEnabled()) {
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

    if ((document as any).pictureInPictureElement) {
      await this.exitPiP();
      return;
    }
    if (this.isPiPEnabled()) {
      await this.requestPiP(video);
    }
  }
}

export const VideoPlaybackManager = new VideoPlaybackManagerImpl();

