import { clsx } from 'clsx/lite';
import AppGrid from '@/components/AppGrid';

function Skeleton({
  className,
}: {
  className?: string
}) {
  return <div
    className={clsx(
      'animate-pulse rounded-2xl',
      'bg-gray-200/80 dark:bg-gray-800/80',
      className,
    )}
  />;
}

function SkeletonLines({
  lines,
}: {
  lines: string[]
}) {
  return <div className="space-y-2">
    {lines.map((line, index) => (
      <Skeleton key={index} className={line} />
    ))}
  </div>;
}

function MediaSidebarSkeleton() {
  return <div className="space-y-3">
    <Skeleton className="h-10 w-full rounded-[1.25rem]" />
    <div className="grid grid-cols-2 gap-2">
      {Array.from({ length: 6 }).map((_, index) => (
        <Skeleton
          key={index}
          className="aspect-[4/5] rounded-[1.15rem]"
        />
      ))}
    </div>
  </div>;
}

function MediaTopEntitiesSkeleton() {
  return <div className="mb-4 flex gap-x-2 md:hidden">
    {Array.from({ length: 3 }).map((_, index) => (
      <Skeleton
        key={index}
        className={clsx(
          'h-8 rounded-full',
          index === 0 ? 'w-28' : index === 1 ? 'w-24' : 'w-20',
        )}
      />
    ))}
  </div>;
}

function MediaHeaderSkeleton({
  withRichContent = false,
}: {
  withRichContent?: boolean
}) {
  return <div className="mt-1.5 space-y-8">
    <div className="grid grid-cols-4 items-start gap-3 md:grid-cols-3 lg:grid-cols-4">
      <div className="col-span-2 space-y-3 uppercase md:col-span-1 lg:col-span-2">
        <Skeleton className="h-9 w-40 rounded-[1.15rem]" />
        <Skeleton className="h-10 w-[min(28rem,100%)] rounded-[1.2rem]" />
      </div>
      <div className="col-span-2 space-y-2 sm:col-span-1">
        <Skeleton className="h-4 w-36 rounded-md" />
        <Skeleton className="h-4 w-28 rounded-md" />
      </div>
      <div className="hidden justify-end sm:flex">
        <div className="flex gap-2">
          <Skeleton className="h-9 w-9 rounded-full" />
          <Skeleton className="h-9 w-9 rounded-full" />
        </div>
      </div>
    </div>
    {withRichContent && (
      <div className="grid grid-cols-4 gap-3 lg:grid-cols-4">
        <div className="col-span-4 space-y-3 lg:col-span-3">
          <Skeleton className="h-4 w-32 rounded-md" />
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-8 w-20 rounded-full" />
            ))}
          </div>
          <SkeletonLines lines={[
            'h-4 w-full',
            'h-4 w-[86%]',
            'h-4 w-[68%]',
          ]} />
        </div>
      </div>
    )}
  </div>;
}

function MediaGridItemsSkeleton({
  count,
}: {
  count: number
}) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
    {Array.from({ length: count }).map((_, index) => (
      <Skeleton
        key={index}
        className={clsx(
          'aspect-[4/5] rounded-[1.25rem]',
          index % 5 === 0 && 'lg:aspect-[16/10]',
        )}
      />
    ))}
  </div>;
}

function MediaLargeRowSkeleton() {
  return (
    <AppGrid
      className="py-1"
      contentMain={
        <div className="space-y-4">
          <Skeleton className="aspect-[16/10] w-full rounded-[1.8rem]" />
        </div>
      }
      contentSide={
        <div className="space-y-4">
          <div className="space-y-3 uppercase">
            <Skeleton className="h-4 w-24 rounded-md" />
            <Skeleton className="h-8 w-full rounded-[1rem]" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-full rounded-md" />
            <Skeleton className="h-4 w-[88%] rounded-md" />
            <Skeleton className="h-4 w-[66%] rounded-md" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton
                key={index}
                className="h-8 rounded-full"
              />
            ))}
          </div>
          <div className="flex justify-between gap-3">
            <Skeleton className="h-5 w-28 rounded-md" />
            <div className="flex gap-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-8 w-8 rounded-full" />
              ))}
            </div>
          </div>
        </div>
      }
      sideHiddenOnMobile
    />
  );
}

function AdminMediaRowsSkeleton({
  rows = 8,
  withToolbar = true,
}: {
  rows?: number
  withToolbar?: boolean
}) {
  return <div className="space-y-4">
    {withToolbar && (
      <div className="flex justify-end gap-4">
        <Skeleton className="h-9 w-28 rounded-[1.2rem]" />
      </div>
    )}
    <div className="space-y-[10px]">
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-[1.25rem] border border-gray-200/80 px-3 py-2.5 dark:border-gray-800/80"
        >
          <Skeleton className="h-16 w-24 rounded-xl" />
          <div className="min-w-0 space-y-2">
            <div className="flex items-start gap-3">
              <Skeleton className={clsx('h-4 rounded-md', index % 3 === 0 ? 'w-[72%]' : 'w-[56%]')} />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="h-3 w-28 rounded-md" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-9 rounded-full" />
            <Skeleton className="h-9 w-9 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  </div>;
}

export function MediaCollectionPageSkeleton({
  dense = false,
  withSidebar = true,
  withHeader = false,
  withRichHeader = false,
}: {
  dense?: boolean
  withSidebar?: boolean
  withHeader?: boolean
  withRichHeader?: boolean
}) {
  return (
    <AppGrid
      contentMain={
        <div className="space-y-5">
          {withSidebar && dense && <MediaTopEntitiesSkeleton />}
          {withHeader && (
            <MediaHeaderSkeleton withRichContent={withRichHeader} />
          )}
          {!withHeader && !dense && (
            <div className="space-y-1">
              <MediaLargeRowSkeleton />
              <MediaLargeRowSkeleton />
            </div>
          )}
          {(dense || withHeader) && (
            <MediaGridItemsSkeleton count={dense ? 9 : 8} />
          )}
        </div>
      }
      contentSide={withSidebar ? <MediaSidebarSkeleton /> : undefined}
      sideHiddenOnMobile
    />
  );
}

export function MediaDetailPageSkeleton() {
  return <div>
    <AppGrid
      className="mt-1.5 mb-6"
      contentMain={<MediaHeaderSkeleton />}
    />
    <div className="md:mb-8">
      <MediaLargeRowSkeleton />
    </div>
    <AppGrid
      contentMain={<MediaGridItemsSkeleton count={6} />}
    />
  </div>;
}

function AdminNavSkeleton() {
  return <div className="flex flex-wrap gap-2">
    {Array.from({ length: 5 }).map((_, index) => (
      <Skeleton
        key={index}
        className={clsx(
          'h-9 rounded-full',
          index === 0 ? 'w-28' : index === 1 ? 'w-24' : 'w-20',
        )}
      />
    ))}
  </div>;
}

export function AdminListPageSkeleton() {
  return <div className="mt-4 space-y-4">
    <AdminNavSkeleton />
    <AdminMediaRowsSkeleton />
  </div>;
}

export function AdminTaxonomyTableSkeleton() {
  return <div className="space-y-6">
    <div className="space-y-3">
      <div className="min-w-[14rem] overflow-x-auto py-[1px]">
        <div className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-2 sm:gap-3">
        {Array.from({ length: 9 }).map((_, index) => (
          <>
            <div key={`entity-${index}`} className="col-span-2 pr-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-7 w-7 rounded-full" />
                <Skeleton className={index % 3 === 0 ? 'h-7 w-36 rounded-full' : 'h-7 w-28 rounded-full'} />
                <Skeleton className="h-6 w-12 rounded-full" />
              </div>
            </div>
            <div key={`actions-${index}`} className="flex flex-nowrap items-center gap-2 sm:gap-3">
              {index % 2 === 0 && (
                <Skeleton className="h-9 w-9 rounded-full" />
              )}
              <Skeleton className="h-9 w-9 rounded-full" />
            </div>
          </>
        ))}
        </div>
      </div>
    </div>
  </div>;
}

export function AdminMediaIndexPageSkeleton() {
  return <div className="mt-4 space-y-4">
    <AdminNavSkeleton />
    <AdminMediaRowsSkeleton />
  </div>;
}

export function AdminMediaUpdatePageSkeleton() {
  return <div className="space-y-5">
    <div className="flex items-center gap-x-2 gap-y-3 flex-wrap min-h-[2.25rem]">
      <div className="flex items-center gap-x-3 gap-y-1 grow flex-wrap">
        <Skeleton className="h-7 w-20 rounded-full" />
        <Skeleton className="h-5 w-3 rounded-full" />
        <Skeleton className="h-7 w-32 rounded-full" />
      </div>
      <Skeleton className="h-10 w-28 rounded-[1.2rem]" />
    </div>
    <div className="space-y-6">
      <div className="space-y-3 rounded-[1.35rem] border border-blue-200/70 px-4 py-4 dark:border-blue-800/50">
        <Skeleton className="h-5 w-48 rounded-md" />
        <SkeletonLines lines={[
          'h-4 w-full',
          'h-4 w-[72%]',
        ]} />
      </div>
      <AdminMediaRowsSkeleton rows={7} withToolbar={false} />
    </div>
  </div>;
}

export function AdminEditPageSkeleton() {
  return <div className="mt-4 space-y-4">
    <AdminNavSkeleton />
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-9 w-56 rounded-[1.2rem]" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-9 rounded-full" />
          <Skeleton className="h-9 w-9 rounded-full" />
        </div>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row">
        <Skeleton className="h-44 w-44 rounded-[1.4rem]" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-72" />
          <div className="flex gap-2">
            <Skeleton className="h-7 w-16 rounded-full" />
            <Skeleton className="h-7 w-20 rounded-full" />
          </div>
          <SkeletonLines lines={[
            'h-4 w-full',
            'h-4 w-[84%]',
          ]} />
        </div>
      </div>
      <Skeleton className="h-14 w-full rounded-[1.4rem]" />
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, index) => (
          <div
            key={index}
            className={clsx(
              'space-y-4 rounded-[1.5rem] border border-gray-200/80 dark:border-gray-800/80',
              'px-4 py-5',
            )}
          >
            <SkeletonLines lines={[
              'h-3 w-24',
              'h-4 w-52',
            ]} />
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  </div>;
}

export function AdminUploadQueueSkeleton() {
  return <div className="space-y-6">
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.9fr)]">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-9 w-44 rounded-[1.2rem]" />
          <div className="flex gap-2">
            <Skeleton className="h-9 w-28 rounded-[1.2rem]" />
            <Skeleton className="h-9 w-24 rounded-[1.2rem]" />
          </div>
        </div>
        <div className="rounded-[1.5rem] border border-dashed border-gray-200/80 p-5 dark:border-gray-800/80">
          <Skeleton className="h-32 w-full rounded-[1.25rem]" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className={clsx(
                'grid grid-cols-[auto_1fr_auto] gap-3 items-center',
                'rounded-[1.25rem] border border-gray-200/80 dark:border-gray-800/80',
                'px-3 py-2.5',
              )}
            >
              <Skeleton className="h-14 w-14 rounded-xl" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-[72%]" />
                <Skeleton className="h-3 w-36" />
              </div>
              <Skeleton className="h-9 w-9 rounded-full" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-9 w-36 rounded-[1.2rem]" />
        <div className="rounded-[1.5rem] border border-gray-200/80 p-4 dark:border-gray-800/80">
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="flex flex-wrap gap-2">
                <Skeleton className="h-8 w-20 rounded-full" />
                {index % 2 === 0 && <Skeleton className="h-8 w-24 rounded-full" />}
                {index % 3 === 0 && <Skeleton className="h-8 w-16 rounded-full" />}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>;
}

export function AdminUploadDetailSkeleton() {
  return <div className="space-y-5">
    <div className="flex items-center justify-between gap-3">
      <Skeleton className="h-9 w-52 rounded-[1.2rem]" />
      <div className="flex gap-2">
        <Skeleton className="h-9 w-24 rounded-[1.2rem]" />
        <Skeleton className="h-9 w-28 rounded-[1.2rem]" />
      </div>
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(21rem,0.85fr)]">
      <div className="space-y-4">
        <Skeleton className="aspect-[16/10] w-full rounded-[1.7rem]" />
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="space-y-3 rounded-[1.4rem] border border-gray-200/80 px-4 py-4 dark:border-gray-800/80"
            >
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-10 w-full rounded-xl" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <div className="rounded-[1.5rem] border border-gray-200/80 px-4 py-4 dark:border-gray-800/80">
          <SkeletonLines lines={[
            'h-3 w-24',
            'h-4 w-48',
            'h-4 w-[88%]',
            'h-4 w-[72%]',
          ]} />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton
              key={index}
              className={clsx(
                'h-11 w-full rounded-[1.1rem]',
                index === 0 ? 'opacity-100' : 'opacity-80',
              )}
            />
          ))}
        </div>
      </div>
    </div>
  </div>;
}

export function AdminProcessingPageSkeleton() {
  return <div className="space-y-6">
    <div className="flex items-center justify-between gap-3">
      <Skeleton className="h-9 w-44 rounded-[1.2rem]" />
      <div className="flex gap-2">
        <Skeleton className="h-9 w-32 rounded-[1.2rem]" />
        <Skeleton className="h-9 w-28 rounded-[1.2rem]" />
      </div>
    </div>
    <div className="grid gap-4 xl:grid-cols-3">
      {Array.from({ length: 3 }).map((_, index) => (
        <div
          key={index}
          className="space-y-4 rounded-[1.5rem] border border-gray-200/80 px-4 py-5 dark:border-gray-800/80"
        >
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-7 w-14 rounded-full" />
          </div>
          <div className="space-y-2">
            {Array.from({ length: index === 0 ? 4 : 3 }).map((_, rowIndex) => (
              <div
                key={rowIndex}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-[1.15rem] bg-gray-100/70 px-3 py-2.5 dark:bg-gray-900/40"
              >
                <Skeleton className="h-11 w-14 rounded-lg" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-[70%]" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-8 w-8 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>;
}

export function AdminInfoSidebarPageSkeleton() {
  return (
    <AppGrid
      contentMain={
        <div className="space-y-5">
          <div className="space-y-3">
            <Skeleton className="h-10 w-52 rounded-[1.3rem]" />
            <SkeletonLines lines={[
              'h-4 w-full',
              'h-4 w-[92%]',
              'h-4 w-[76%]',
            ]} />
          </div>
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="space-y-3 rounded-[1.5rem] border border-gray-200/80 px-4 py-5 dark:border-gray-800/80"
              >
                <Skeleton className="h-4 w-40" />
                <SkeletonLines lines={[
                  'h-4 w-full',
                  index % 2 === 0 ? 'h-4 w-[84%]' : 'h-4 w-[68%]',
                ]} />
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      }
      contentSide={
        <div className="space-y-3">
          <Skeleton className="h-10 w-full rounded-[1.25rem]" />
          {Array.from({ length: 7 }).map((_, index) => (
            <Skeleton
              key={index}
              className={clsx(
                'h-9 w-full rounded-[1.1rem]',
                index === 0 ? 'opacity-100' : 'opacity-80',
              )}
            />
          ))}
        </div>
      }
      sideHiddenOnMobile
    />
  );
}

export function AdminUtilityPageSkeleton() {
  return <div className="space-y-5">
    <div className="space-y-3">
      <Skeleton className="h-10 w-44 rounded-[1.3rem]" />
      <SkeletonLines lines={[
        'h-4 w-full',
        'h-4 w-[82%]',
      ]} />
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      {Array.from({ length: 4 }).map((_, index) => (
        <div
          key={index}
          className="space-y-4 rounded-[1.5rem] border border-gray-200/80 px-4 py-5 dark:border-gray-800/80"
        >
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-8 w-20 rounded-full" />
          </div>
          <SkeletonLines lines={[
            'h-4 w-full',
            'h-4 w-[74%]',
          ]} />
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      ))}
    </div>
  </div>;
}

export function AdminEntityEditPageSkeleton() {
  return <div className="space-y-5">
    <div className="flex items-center gap-x-2 gap-y-3 flex-wrap min-h-[2.25rem]">
      <div className="flex items-center gap-x-3 gap-y-1 grow flex-wrap">
        <Skeleton className="h-7 w-20 rounded-full" />
        <Skeleton className="h-5 w-3 rounded-full" />
        <Skeleton className="h-7 w-36 rounded-full" />
      </div>
      <Skeleton className="h-9 w-28 rounded-[1.2rem]" />
    </div>
    <div className="space-y-4">
      <div className="space-y-4 rounded-[1.5rem] border border-gray-200/80 px-4 py-5 dark:border-gray-800/80">
        <SkeletonLines lines={[
          'h-3 w-20',
          'h-4 w-44',
        ]} />
        <Skeleton className="h-11 w-full rounded-xl" />
        <Skeleton className="h-11 w-full rounded-xl" />
      </div>
      <div className="space-y-4 rounded-[1.5rem] border border-gray-200/80 px-4 py-5 dark:border-gray-800/80">
        <Skeleton className="h-4 w-32" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton
              key={index}
              className="aspect-[4/5] rounded-[1.15rem]"
            />
          ))}
        </div>
      </div>
    </div>
  </div>;
}
