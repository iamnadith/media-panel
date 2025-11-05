'use client';

import { StorageListItem, StorageListResponse } from '@/platforms/storage';
import AdminBatchUploadActions from './AdminBatchUploadActions';
import { useEffect, useMemo, useState } from 'react';
import { Tags } from '@/tag';
import AdminUploadsTable from './AdminUploadsTable';
import { Albums } from '@/album';

export type UrlAddStatus = StorageListItem & {
  status?: 'waiting' | 'adding' | 'added'
  statusMessage?: string
  draftTitle?: string
  progress?: number
};

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ? fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';

export default function AdminUploadsClient({
  urls,
  uniqueTags,
  uniqueAlbums,
}: {
  urls: StorageListResponse
  uniqueTags: Tags
  uniqueAlbums: Albums
}) {
  const urlsWithDefaults = useMemo(() => urls.map(item => ({
    ...item,
    draftTitle: deriveTitleFromFileName(item.fileName),
  })), [urls]);

  const [urlAddStatuses, setUrlAddStatuses] =
    useState<UrlAddStatus[]>(urlsWithDefaults);

  useEffect(() => {
    // Overwrite local state when server state changes
    setUrlAddStatuses(urlsWithDefaults);
  }, [urlsWithDefaults]);

  const uploadUrls = useMemo(() => urlAddStatuses
    .map(({ url }) => url), [urlAddStatuses]);
  const uploadTitles = useMemo(() => urlAddStatuses
    .map(({ draftTitle }) => draftTitle ?? ''), [urlAddStatuses]);
  const uploadOriginalFileNames = useMemo(() => urlAddStatuses
    .map(({ fileName }) => fileName
      ? fileName.replace(new RegExp(`^${'upload'}-+`, 'i'), '')
      : undefined), [urlAddStatuses]);

  const [isAdding, setIsAdding] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  return (
    <div className="space-y-4">
      {(urls.length > 1 || isAdding) &&
      <AdminBatchUploadActions {...{
        uploadUrls,
        uploadTitles,
        uploadOriginalFileNames,
        uniqueAlbums,
        uniqueTags,
          isAdding,
          setIsAdding,
          setUrlAddStatuses,
          isDeleting,
          setIsDeleting,
        }} />}
      <AdminUploadsTable {...{
        isAdding,
        urlAddStatuses,
        setUrlAddStatuses,
        isDeleting,
        setIsDeleting,
      }} />
    </div>
  );
}
