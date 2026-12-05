// The browser owns the image bytes. Remember only stable Drive poster URLs
// that loaded recently, so adjacent detail pages can try the same cache key.
const MAX_RECENT_POSTERS = 128;
const RECENT_POSTER_TTL_MS = 30_000;
const recentPosters = new Map<string, number>();

export const wasGridPosterRecentlyLoaded = (src: string) =>
  (recentPosters.get(src) ?? 0) > Date.now();

export const rememberGridPoster = (src: string) => {
  recentPosters.delete(src);
  recentPosters.set(src, Date.now() + RECENT_POSTER_TTL_MS);
  if (recentPosters.size > MAX_RECENT_POSTERS) {
    const oldest = recentPosters.keys().next();
    if (!oldest.done) { recentPosters.delete(oldest.value); }
  }
};

export const forgetGridPoster = (src: string) => recentPosters.delete(src);
