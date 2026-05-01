'use client';

import LinkWithIconLoader from '@/components/LinkWithIconLoader';
import LoaderButton from '@/components/primitives/LoaderButton';
import Note from '@/components/Note';
import AppGrid from '@/components/AppGrid';
import Spinner from '@/components/Spinner';
import {
  PATH_ADMIN_CONFIGURATION,
  PATH_ADMIN_INSIGHTS,
  PATH_ADMIN_MEDIA_UPDATES,
  checkPathPrefix,
  isPathAdminInfo,
  isPathTopLevelAdmin,
} from '@/app/path';
import { useAppState } from '@/app/AppState';
import { clsx } from 'clsx/lite';
import { differenceInMinutes } from 'date-fns';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { FaRegClock } from 'react-icons/fa';
import AdminAppInfoIcon from './AdminAppInfoIcon';
import AdminInfoNav from './AdminInfoNav';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import MaskedScroll from '@/components/MaskedScroll';
import { FaPlus } from 'react-icons/fa6';
import MediaUploadWithStatus from '@/media/MediaUploadWithStatus';
import { PRESERVE_ORIGINAL_UPLOADS } from '@/app/config';

// Updates from past 5 minutes considered recent
const areTimesRecent = (dates: Date[]) => dates
  .some(date => differenceInMinutes(new Date(), date) < 5);

export default function AdminNavClient({
  items,
  mostRecentMediaUpdateTime,
  includeInsights = true,
}: {
  items: {
    label: string,
    href: string,
    count: number,
  }[]
  mostRecentMediaUpdateTime?: Date
  includeInsights?: boolean
}) {
  const pathname = usePathname();

  const {
    adminUpdateTimes = [],
    startUpload,
    uploadInputRef,
    uploadState: { isUploading },
  } = useAppState();

  const updateTimes = useMemo(() =>
    (mostRecentMediaUpdateTime ? [mostRecentMediaUpdateTime] : [])
      .concat(adminUpdateTimes)
  , [mostRecentMediaUpdateTime, adminUpdateTimes]);

  const [hasRecentUpdates, setHasRecentUpdates] =
    useState(areTimesRecent(updateTimes));

  useEffect(() => {
    // Check every 1 second if update times are recent
    const interval = setInterval(() =>
      setHasRecentUpdates(areTimesRecent(updateTimes))
    , 1_000);
    return () => clearInterval(interval);
  }, [updateTimes]);

  const shouldShowBanner =
    hasRecentUpdates &&
    isPathTopLevelAdmin(pathname) &&
    pathname !== PATH_ADMIN_MEDIA_UPDATES;

  return (
    <AppGrid
      contentMain={
        <div className="space-y-4">
          <div className={clsx(
            'flex gap-2 pb-3',
            'border-b border-gray-200 dark:border-gray-800',
          )}>
            <MaskedScroll
              className="grow -mx-1 flex gap-0.5 md:gap-1.5"
              direction="horizontal"
            >
              {items.map(({ label, href, count }) =>
                <LinkWithLoaderBackground
                  key={label}
                  href={href}
                  className={clsx(
                    'flex gap-0.5',
                    checkPathPrefix(pathname, href) ? 'font-bold' : 'text-dim',
                    'hover:text-main active:text-medium',
                  )}
                  prefetch={false}
                >
                  <span>{label}</span>
                  {count > 0 &&
                    <span>({count})</span>}
                </LinkWithLoaderBackground>)}
            </MaskedScroll>
            <LoaderButton
              icon={<FaPlus size={16} />}
              isLoading={isUploading}
              onClick={() => { void startUpload?.(); }}
              styleAs="link-without-hover"
              hideText="always"
              tooltip="Upload media"
              className={clsx(
                'self-center justify-center',
                'h-6! w-6! rounded-full border',
                'border-gray-300 dark:border-gray-700',
                'bg-gray-50 dark:bg-gray-900',
                'text-main hover:text-main active:text-dim',
              )}
              classNameIcon="min-w-0! translate-y-0!"
            />
            <LinkWithIconLoader
              href={includeInsights
                ? PATH_ADMIN_INSIGHTS
                : PATH_ADMIN_CONFIGURATION}
              className={clsx(
                isPathAdminInfo(pathname)
                  ? 'font-bold'
                  : 'text-dim',
                'hover:text-main active:text-dim',
              )}
              icon={<AdminAppInfoIcon />}
              loader={<Spinner className="translate-y-[-0.75px]" />}
            />
            <MediaUploadWithStatus
              inputId="admin-nav-upload-input"
              inputRef={uploadInputRef}
              shouldResize={!PRESERVE_ORIGINAL_UPLOADS}
              showButton={false}
              showStatusText={false}
            />
          </div>
          {shouldShowBanner &&
            <Note icon={<FaRegClock className="shrink-0" />}>
              Media updates detected—they may take several minutes to show up
              for visitors
            </Note>}
          {isPathAdminInfo(pathname) &&
            <AdminInfoNav {...{ includeInsights }} />}
        </div>
      }
    />
  );
}
