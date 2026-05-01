import { getStorageUploadUrlsNoStore } from '@/platforms/storage/cache';
import AppGrid from '@/components/AppGrid';
import { getUniqueTagsCached } from '@/media/cache';
import AdminUploadsClient from '@/admin/AdminUploadsClient';
import { getAlbumsWithMeta } from '@/album/query';

export const maxDuration = 60;

export default async function AdminUploadsPage() {
  const urls = await getStorageUploadUrlsNoStore();
  const uniqueAlbums = await getAlbumsWithMeta();
  const uniqueTags = await getUniqueTagsCached();

  return (
    <AppGrid
      contentMain={
        <AdminUploadsClient {...{
          urls,
          uniqueAlbums,
          uniqueTags,
          autoAdd: true,
        }} />}
    />
  );
}
