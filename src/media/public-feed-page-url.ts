import type { MediaQueryOptions } from '@/db';

export function getPublicFeedPageUrl(
  options: MediaQueryOptions,
  view?: 'grid' | 'full',
) {
  // Match the request URL emitted by the server and by the paginated client.
  const fields = Object.entries(options).sort(([left], [right]) => left.localeCompare(right, 'en'));
  const search = new URLSearchParams({ page: JSON.stringify(Object.fromEntries(fields)) });
  if (view === 'full') { search.set('view', view); }
  return `/api/media/grid-page?${search}`;
}
