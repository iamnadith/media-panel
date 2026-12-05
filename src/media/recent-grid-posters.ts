// The browser owns the image bytes. Keep the last working URL for each Drive
// poster, including a fresh retry URL that already loaded successfully.
const MAX_RECENT_POSTERS = 128;
const RECENT_POSTER_TTL_MS = 30_000;
const recentPosters = new Map<string, { url: string, expiresAt: number }>();

export const getRecentGridPoster = (src: string) => {
  const recent = recentPosters.get(src);
  if (recent && recent.expiresAt > Date.now()) { return recent.url; }
  if (recent) { recentPosters.delete(src); }
};

export const wasGridPosterRecentlyLoaded = (src: string) =>
  Boolean(getRecentGridPoster(src));

export const rememberGridPoster = (src: string, url = src) => {
  recentPosters.delete(src);
  recentPosters.set(src, { url, expiresAt: Date.now() + RECENT_POSTER_TTL_MS });
  if (recentPosters.size > MAX_RECENT_POSTERS) {
    const oldest = recentPosters.keys().next();
    if (!oldest.done) { recentPosters.delete(oldest.value); }
  }
};

export const forgetGridPoster = (src: string, url: string) => {
  if (recentPosters.get(src)?.url === url) { recentPosters.delete(src); }
};
