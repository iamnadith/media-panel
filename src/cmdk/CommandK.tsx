import CommandKClient from './CommandKClient';
import { getMediaMetaCached } from '@/media/cache';
import { photoQuantityText } from '@/media';
import { getDataForCategoriesCached } from '@/category/cache';
import { getAppText } from '@/i18n/state/server';
import {
  getUniqueCategories,
  getUniquePerformersWithMeta,
  getUniqueStudiosWithMeta,
  getUniqueVideoContentTypesWithMeta,
} from '@/media/query';

export default async function CommandK() {
  const [
    count,
    categories,
    categoryItems,
    studioItems,
    performerItems,
    contentTypeItems,
  ] = await Promise.all([
    getMediaMetaCached()
      .then(({ count }) => count)
      .catch(() => 0),
    getDataForCategoriesCached(),
    getUniqueCategories().catch(() => []),
    getUniqueStudiosWithMeta().catch(() => []),
    getUniquePerformersWithMeta().catch(() => []),
    getUniqueVideoContentTypesWithMeta().catch(() => []),
  ]);

  const appText = await getAppText();

  return (
    <CommandKClient
      {...categories}
      categories={categoryItems}
      studios={studioItems}
      performers={performerItems}
      contentTypes={contentTypeItems}
      footer={photoQuantityText(count, appText, false)}
    />
  );
}
