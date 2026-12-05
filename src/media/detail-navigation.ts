import { pathForMedia } from '@/app/path';
import { getAdjacentMedia, type Media } from '.';

export type MediaDestination = { id: string, href: string };

export type AdjacentMediaNavigation = {
  previous?: MediaDestination
  next?: MediaDestination
};

export function getAdjacentMediaNavigation(
  photo: Media,
  photos: Media[],
  options: Omit<Parameters<typeof pathForMedia>[0], 'photo'>,
): AdjacentMediaNavigation {
  const { previous, next } = getAdjacentMedia(photo, photos);
  const destination = (photo?: Media) => photo && ({
    id: photo.id,
    href: pathForMedia({ ...options, photo }),
  });
  return { previous: destination(previous), next: destination(next) };
}
