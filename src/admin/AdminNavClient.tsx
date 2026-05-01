'use client';

import LinkWithIconLoader from '@/components/LinkWithIconLoader';
import Note from '@/components/Note';
import AppGrid from '@/components/AppGrid';
import Spinner from '@/components/Spinner';
import {
  PATH_ADMIN_CONFIGURATION,
  PATH_ADMIN_INSIGHTS,
  PATH_ADMIN_MEDIA_UPDATES,
  PATH_ADMIN_UPLOADS,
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
import { useAppText } from '@/i18n/state/client';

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
  const appText = useAppText();

  const {
    adminUpdateTimes = [],
    startUpload,
    uploadState: {
      clientUploads,
      uploadMetadataByUrl,
    },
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
  const uploadCountFromClient =
    clientUploads.length + Object.keys(uploadMetadataByUrl).length;
  const navItems = useMemo(() => {
    const hasUploadsLink = items.some(({ href }) =>
      href === PATH_ADMIN_UPLOADS);
    if (
      hasUploadsLink ||
      (
        uploadCountFromClient === 0 &&
        !checkPathPrefix(pathname, PATH_ADMIN_UPLOADS)
      )
    ) {
      return items;
    }
    const uploadsItem = {
      label: appText.admin.uploadPlural,
      href: PATH_ADMIN_UPLOADS,
      count: uploadCountFromClient,
    };
    return [
      ...items.slice(0, 1),
      uploadsItem,
      ...items.slice(1),
    ];
  }, [
    appText.admin.uploadPlural,
    items,
    pathname,
    uploadCountFromClient,
  ]);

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
              {navItems.map(({ label, href, count }) =>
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
            <button
              type="button"
              onClick={() => { void startUpload?.(); }}
              aria-label="Upload media"
              title="Upload media"
              className={clsx(
                'relative inline-flex self-center items-center justify-center',
                'size-5! rounded-full border border-main',
                'bg-dim hover:bg-medium active:bg-extra-dim',
                'text-main shadow-sm',
                'transition-colors',
              )}
            >
              <span
                aria-hidden="true"
                className={clsx(
                  'absolute left-1/2 top-1/2 block h-[2px] w-2.5',
                  '-translate-x-1/2 -translate-y-1/2 rounded-full',
                  'bg-current',
                )}
              />
              <span
                aria-hidden="true"
                className={clsx(
                  'absolute left-1/2 top-1/2 block h-2.5 w-[2px]',
                  '-translate-x-1/2 -translate-y-1/2 rounded-full',
                  'bg-current',
                )}
              />
            </button>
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
