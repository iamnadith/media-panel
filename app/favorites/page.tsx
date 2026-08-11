import { redirect } from 'next/navigation';
import Container from '@/components/Container';
import MediaGrid from '@/media/MediaGrid';
import { getMediaNoStore } from '@/media/cache';
import { auth } from '@/auth/server';
import { getUserFavoriteMediaIds } from '@/auth/users';
import { PATH_SIGN_IN } from '@/app/path';

export const dynamic = 'force-dynamic';

export default async function FavoritesPage() {
  const session = await auth();
  if (!session?.user?.id || session.user.status !== 'active') {
    redirect(PATH_SIGN_IN);
  }

  const ids = await getUserFavoriteMediaIds(session.user.id);
  const photos = ids.length
    ? await getMediaNoStore({ ids, limit: ids.length })
    : [];

  return (
    <Container centered={false} className="items-stretch">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-main">Favorites</h1>
        <p className="text-medium">
          {photos.length
            ? `${photos.length} saved ${photos.length === 1 ? 'item' : 'items'}`
            : 'Your saved media will appear here.'}
        </p>
      </div>
      {photos.length > 0 && <MediaGrid photos={photos} />}
    </Container>
  );
}
