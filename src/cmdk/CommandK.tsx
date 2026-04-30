import CommandKClient from './CommandKClient';
import { getMediaMetaCached } from '@/media/cache';
import { photoQuantityText } from '@/media';
import { getDataForCategoriesCached } from '@/category/cache';
import { getAppText } from '@/i18n/state/server';

export default async function CommandK() {
  const [
    count,
    categories,
  ] = await Promise.all([
    getMediaMetaCached()
      .then(({ count }) => count)
      .catch(() => 0),
    getDataForCategoriesCached(),
  ]);

  const appText = await getAppText();

  return (
    <CommandKClient
      {...categories}
      footer={photoQuantityText(count, appText, false)}
    />
  );
}
