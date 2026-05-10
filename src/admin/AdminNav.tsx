import { getUnregisteredStorageUploads } from './processing/server';
import {
  getMediaMetaCached,
  getUniqueCategoriesCached,
  getMediaMostRecentUpdateCached,
  getUniqueRecipesCached,
  getUniqueTagsCached,
} from '@/media/cache';
import {
  PATH_ADMIN_ALBUMS,
  PATH_ADMIN_CATEGORIES,
  PATH_ADMIN_MEDIA,
  PATH_ADMIN_PROCESSING,
  PATH_ADMIN_RECIPES,
  PATH_ADMIN_TAGS,
  PATH_ADMIN_UPLOADS,
} from '@/app/path';
import AdminNavClient from './AdminNavClient';
import { getAppText } from '@/i18n/state/server';
import { getAlbumsWithMeta } from '@/album/query';
import { countMediaProcessing } from '@/media/query';

export default async function AdminNav() {
  const [
    countMedia,
    countProcessing,
    countAlbums,
    countCategories,
    countTags,
    countRecipes,
    mostRecentMediaUpdateTime,
  ] = await Promise.all([
    getMediaMetaCached({ hidden: 'include' })
      .then(({ count }) => count)
      .catch(() => 0),
    Promise.all([
      countMediaProcessing().catch(() => 0),
      getUnregisteredStorageUploads()
        .then(urls => urls.length)
        .catch(() => 0),
    ]).then(([mediaProcessingCount, detectedUploadCount]) =>
      mediaProcessingCount + detectedUploadCount),
    getAlbumsWithMeta().then(albums => albums.length)
      .catch(() => 0),
    getUniqueCategoriesCached().then(categories => categories.length)
      .catch(() => 0),
    getUniqueTagsCached().then(tags => tags.length)
      .catch(() => 0),
    getUniqueRecipesCached().then(recipes => recipes.length)
      .catch(() => 0),
    getMediaMostRecentUpdateCached().catch(() => undefined),
  ]);

  const appText = await getAppText();

  const includeInsights = countMedia > 0;

  // Media
  const items = [{
    label: appText.photo.photoPlural,
    href: PATH_ADMIN_MEDIA,
    count: countMedia,
  }];

  // Uploads
  if (countProcessing > 0) { items.push({
    label: 'Processing',
    href: PATH_ADMIN_PROCESSING,
    count: countProcessing,
  }); }

  // Albums
  if (countAlbums > 0) { items.push({
    label: appText.category.albumPlural,
    href: PATH_ADMIN_ALBUMS,
    count: countAlbums,
  }); }

  if (countCategories > 0) { items.push({
    label: 'Categories',
    href: PATH_ADMIN_CATEGORIES,
    count: countCategories,
  }); }

  // Tags
  if (countTags > 0) { items.push({
    label: appText.category.tagPlural,
    href: PATH_ADMIN_TAGS,
    count: countTags,
  }); }

  // Recipes
  if (countRecipes > 0) { items.push({
    label: appText.category.recipePlural,
    href: PATH_ADMIN_RECIPES,
    count: countRecipes,
  }); }

  return (
    <AdminNavClient {...{
      items,
      mostRecentMediaUpdateTime,
      includeInsights,
    }} />
  );
}
