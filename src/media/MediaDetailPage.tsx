import AnimateItems from '@/components/AnimateItems';
import {
  Media,
  MediaDateRangePostgres,
  getNextMedia,
  getPreviousMedia,
} from '.';
import { MediaSetCategory } from '../category';
import AppGrid from '@/components/AppGrid';
import MediaDetailRelated from './MediaDetailRelated';
import TagHeader from '@/tag/TagHeader';
import CameraHeader from '@/camera/CameraHeader';
import FilmHeader from '@/film/FilmHeader';
import { TAG_PRIVATE } from '@/tag';
import PrivateHeader from '@/tag/PrivateHeader';
import FocalLengthHeader from '@/focal/FocalLengthHeader';
import MediaHeader from './MediaHeader';
import RecipeHeader from '@/recipe/RecipeHeader';
import { Suspense, use, type ReactNode } from 'react';
import LensHeader from '@/lens/LensHeader';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';
import YearHeader from '@/year/YearHeader';
import RecentsHeader from '@/recents/RecentsHeader';
import AlbumHeader from '@/album/AlbumHeader';
import { pathForMedia } from '@/app/path';
import MediaDetailScrollReset from './MediaDetailScrollReset';
import type { SortBy } from './sort';
import MediaDetailStatusRefresh from './MediaDetailStatusRefresh';
import MediaDetailHero from './MediaDetailHero';

type DetailNavigation = {
  photos: Media[]
  photosGrid?: Media[]
  indexNumber?: number
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
};

function DeferredNavigationSection({ navigation, render }: {
  navigation: Promise<DetailNavigation>
  render: (value: DetailNavigation) => ReactNode
}) {
  return render(use(navigation));
}

type CollectionMetadata = {
  count?: number
  dateRange?: MediaDateRangePostgres
};

function DeferredCollectionHeader({ metadata, navigation, initialNavigation, render }: {
  metadata: Promise<CollectionMetadata>
  navigation?: Promise<DetailNavigation>
  initialNavigation: DetailNavigation
  render: (metadata: CollectionMetadata, navigation: DetailNavigation) => ReactNode
}) {
  return render(use(metadata), navigation ? use(navigation) : initialNavigation);
}

export default function MediaDetailPage({
  photo,
  photos,
  photosGrid,
  sortBy,
  shuffleSeed,
  query,
  detailNavigation,
  recent,
  year,
  camera,
  lens,
  album,
  tag,
  category,
  studio,
  performer,
  contentType,
  film,
  recipe,
  focal,
  indexNumber,
  collectionMetadata,
  shouldShare,
  includeFavoriteInAdminMenu,
  headerOverride,
}: {
  photo: Media
  photos: Media[]
  photosGrid?: Media[]
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
  detailNavigation?: Promise<DetailNavigation>
  indexNumber?: number
  collectionMetadata?: Promise<CollectionMetadata>
  shouldShare?: boolean
  includeFavoriteInAdminMenu?: boolean
  headerOverride?: (metadata: CollectionMetadata, navigation: DetailNavigation) => ReactNode
} & MediaSetCategory) {
  const renderCollectionHeader = (
    { count, dateRange }: CollectionMetadata,
    navigation: DetailNavigation,
  ) => {
    if (headerOverride) { return headerOverride({ count, dateRange }, navigation); }
    const { photos, indexNumber } = navigation;
    if (year) {
      return <YearHeader
        year={year}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
    if (recent) {
      return <RecentsHeader
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
    if (camera) {
      return <CameraHeader
        camera={camera}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
    if (lens) {
      return <LensHeader
        lens={lens}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
    if (album) {
      return <AlbumHeader
        album={album}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
    if (tag) {
      return tag === TAG_PRIVATE
        ? <PrivateHeader
          photos={photos}
          selectedMedia={photo}
          indexNumber={indexNumber}
          count={count ?? 0}
        />
        : <TagHeader
          key={tag}
          tag={tag}
          photos={photos}
          selectedMedia={photo}
          indexNumber={indexNumber}
          count={count}
          dateRange={dateRange}
        />;
    }
    if (film) {
      return <FilmHeader
        film={film}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
    if (recipe) {
      return <RecipeHeader
        recipe={recipe}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
      />;
    }
    if (focal) {
      return <FocalLengthHeader
        focal={focal}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
      />;
    }
  };

  const categoryPathParams = {
    recent,
    year,
    camera,
    lens,
    album,
    tag,
    category,
    studio,
    performer,
    contentType,
    film,
    recipe,
    focal,
  };
  const getAdjacentMedia = (photos: Media[]) => ({
    previous: getPreviousMedia(photo, photos),
    next: getNextMedia(photo, photos),
  });
  const getSwipePaths = ({ photos, sortBy, shuffleSeed, query }: DetailNavigation) => {
    const { previous, next } = getAdjacentMedia(photos);
    const pathOptions = { sortBy, shuffleSeed, query, ...categoryPathParams };
    return {
      swipePreviousPath: previous
        ? pathForMedia({ photo: previous, ...pathOptions })
        : undefined,
      swipeNextPath: next
        ? pathForMedia({ photo: next, ...pathOptions })
        : undefined,
    };
  };
  const getAdjacentNavigation = ({ photos, sortBy, shuffleSeed, query }: DetailNavigation) => ({
    adjacentMedia: getAdjacentMedia(photos),
    sortBy,
    shuffleSeed,
    query,
  });
  const initialHeader =
    <MediaHeader
      selectedMedia={photo}
      photos={[photo]}
      {...getAdjacentNavigation({ photos, sortBy, shuffleSeed, query })}
      deferredNavigation={collectionMetadata ? undefined : detailNavigation?.then(getAdjacentNavigation)}
      recipe={recipe}
      hasAiTextGeneration={AI_CONTENT_GENERATION_ENABLED}
    />;
  const renderRelated = ({ photos, photosGrid, sortBy, shuffleSeed, query }: DetailNavigation) =>
    <MediaDetailRelated
      photos={photosGrid ?? photos}
      mainPlaybackMediaId={photo.id}
      selectedMedia={photo}
      sortBy={sortBy}
      shuffleSeed={shuffleSeed}
      query={query}
      {...categoryPathParams}
    />;
  const initialNavigation = { photos, photosGrid, indexNumber, sortBy, shuffleSeed, query };
  const heroProps = detailNavigation
    ? { deferredSwipePaths: detailNavigation.then(getSwipePaths) }
    : getSwipePaths(initialNavigation);
  const deferredHeader = collectionMetadata
    ? <DeferredCollectionHeader
      metadata={collectionMetadata}
      navigation={detailNavigation}
      initialNavigation={initialNavigation}
      render={renderCollectionHeader}
    />
    : undefined;

  return (
    <div>
      {photo.mediaType === 'video' &&
        (photo.transcodeStatus === 'pending' ||
          photo.transcodeStatus === 'processing') &&
        <MediaDetailStatusRefresh />}
      <MediaDetailScrollReset />
      <AppGrid
        className="mt-1.5 mb-6"
        contentMain={deferredHeader
          ? <Suspense fallback={initialHeader}>{deferredHeader}</Suspense>
          : initialHeader}
      />
      <AnimateItems
        className="md:mb-8"
        animateFromAppState
        fade={false}
        removeTransformAfterAnimation
        items={[
          <MediaDetailHero
            key={photo.id}
            photo={photo}
            album={album}
            primaryTag={tag}
            camera={camera}
            lens={lens}
            tag={tag}
            category={category}
            studio={studio}
            performer={performer}
            contentType={contentType}
            film={film}
            recipe={recipe}
            focal={focal}
            priority
            preloadSubtitleManifest={false}
            broadcastDetailVideoPlayback
            mountPreviewOnlyWhenVisible={false}
            prefetchRelatedLinks={false}
            preloadFullVideoDownload
            recent={recent}
            year={year}
            showTitle={Boolean(collectionMetadata)}
            showTitleAsH1
            showCamera={!camera}
            showLens={!lens}
            showFilm={!film}
            showRecipe={!recipe}
            shouldShare={shouldShare}
            shouldShareRecents={recent !== undefined}
            shouldShareYear={year !== undefined}
            shouldShareCamera={camera !== undefined}
            shouldShareLens={lens !== undefined}
            shouldShareAlbum={album !== undefined}
            shouldShareTag={tag !== undefined}
            shouldShareFilm={film !== undefined}
            shouldShareRecipe={recipe !== undefined}
            shouldShareFocalLength={focal !== undefined}
            includeFavoriteInAdminMenu={includeFavoriteInAdminMenu}
            showAdminKeyCommands
            {...heroProps}
          />,
        ]}
      />
      {detailNavigation ? <Suspense>
        <DeferredNavigationSection
          navigation={detailNavigation}
          render={renderRelated}
        />
      </Suspense> : renderRelated(initialNavigation)}
    </div>
  );
}
