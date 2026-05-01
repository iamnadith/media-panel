'use client';

import {
  getFileNamePartsFromStorageUrl,
  StorageListItem,
  StorageListResponse,
} from '@/platforms/storage';
import AdminBatchUploadActions from './AdminBatchUploadActions';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Tags } from '@/tag';
import AdminUploadsTable from './AdminUploadsTable';
import { Albums } from '@/album';
import { addUploadsAction } from '@/media/actions';
import {
  generateLocalNaivePostgresString,
  generateLocalPostgresString,
} from '@/utility/date';
import { readStreamableValue } from '@ai-sdk/rsc';
import sleep from '@/utility/sleep';
import { useRouter } from 'next/navigation';
import { useAppState } from '@/app/AppState';

export type UrlAddStatus = StorageListItem & {
  status?: 'uploading' | 'waiting' | 'adding' | 'added' | 'error'
  statusMessage?: string
  draftTitle?: string
  progress?: number
  isClientUpload?: boolean
};

const UPLOAD_BATCH_SIZE = 1;
const AUTO_SYNC_POLL_INTERVAL_MS = 10000;

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ? fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';

const getDisplayFileName = (url: string, fileName?: string) =>
  getFileNamePartsFromStorageUrl(url).fileName || fileName || '';

export default function AdminUploadsClient({
  urls,
  uniqueTags,
  uniqueAlbums,
  autoAdd = false,
}: {
  urls: StorageListResponse
  uniqueTags: Tags
  uniqueAlbums: Albums
  autoAdd?: boolean
}) {
  const router = useRouter();
  const { uploadState, setUploadState } = useAppState();
  const { clientUploads } = uploadState;
  const metadataByUrl = uploadState.uploadMetadataByUrl ?? {};
  const urlsWithDefaults = useMemo(() => urls.map(item => ({
    ...item,
    fileName: metadataByUrl[item.url]?.originalFileName ??
      getDisplayFileName(item.url, item.fileName),
    draftTitle: metadataByUrl[item.url]?.title ??
      deriveTitleFromFileName(
        metadataByUrl[item.url]?.originalFileName ??
        getDisplayFileName(item.url, item.fileName),
      ),
  })), [metadataByUrl, urls]);
  const urlsWithDefaultsSignature = useMemo(
    () => urlsWithDefaults.map(({ url }) => url).join('|'),
    [urlsWithDefaults],
  );

  const [urlAddStatuses, setUrlAddStatuses] =
    useState<UrlAddStatus[]>(urlsWithDefaults);
  const clientUploadStatuses = useMemo<UrlAddStatus[]>(
    () => clientUploads.map(upload => ({
      url: upload.previewUrl,
      fileName: upload.fileName,
      status: upload.status === 'uploading'
        ? 'uploading'
        : upload.status === 'processing'
          ? 'waiting'
          : 'error',
      statusMessage: upload.statusMessage ??
        (upload.status === 'uploading'
          ? 'Uploading'
          : upload.status === 'processing'
            ? 'Processing'
            : 'Upload failed'),
      draftTitle: deriveTitleFromFileName(upload.fileName),
      progress: upload.progress,
      isClientUpload: true,
    })),
    [clientUploads],
  );

  useEffect(() => {
    setUrlAddStatuses(urlsWithDefaults);
  }, [urlsWithDefaultsSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  const uploadUrls = useMemo(() => urlAddStatuses
    .map(({ url }) => url), [urlAddStatuses]);
  const uploadTitles = useMemo(() => urlAddStatuses
    .map(({ draftTitle }) => draftTitle ?? ''), [urlAddStatuses]);
  const uploadOriginalFileNames = useMemo(() => urlAddStatuses
    .map(({ fileName }) => fileName || undefined), [urlAddStatuses]);

  const [isAdding, setIsAdding] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const autoAddStatusText = useMemo(() => {
    if (!autoAdd || urlAddStatuses.length === 0) { return undefined; }
    const addedCount = urlAddStatuses.filter(({ status }) => status === 'added')
      .length;
    const errorCount = urlAddStatuses.filter(({ status }) => status === 'error')
      .length;
    const activeStatus = urlAddStatuses.find(({ status }) =>
      status === 'adding') ?? urlAddStatuses.find(({ status }) =>
      status === 'waiting') ?? urlAddStatuses[0];
    const parts = [
      `Processing ${addedCount}/${urlAddStatuses.length}`,
      errorCount > 0 ? `${errorCount} failed` : undefined,
      activeStatus?.statusMessage,
    ].filter(Boolean);
    return parts.join(' - ');
  }, [autoAdd, urlAddStatuses]);
  const autoAddSignature = useMemo(
    () => uploadUrls.join('|'),
    [uploadUrls],
  );
  const processedAutoAddSignature = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!autoAdd || isAdding || uploadUrls.length === 0) { return; }
    if (processedAutoAddSignature.current === autoAddSignature) { return; }

    processedAutoAddSignature.current = autoAddSignature;
    const metadataByUrl = uploadState.uploadMetadataByUrl ?? {};
    let cancelled = false;

    const runAutoAdd = async () => {
      setIsAdding(true);
      setUrlAddStatuses(current => current.map((status, index) => ({
        ...status,
        status: index === 0 ? 'adding' : 'waiting',
        statusMessage: index === 0
          ? 'Processing'
          : 'Processing',
      })));

      const pendingUrls = uploadUrls.slice();
      const pendingTitles = uploadTitles.slice();
      const pendingOriginals = uploadOriginalFileNames.slice();
      const addedUrls: string[] = [];

      try {
        while (pendingUrls.length > 0 && !cancelled) {
          const nextUrls = pendingUrls.splice(0, UPLOAD_BATCH_SIZE);
          const nextTitles = pendingTitles.splice(0, UPLOAD_BATCH_SIZE);
          const nextOriginals = pendingOriginals.splice(0, UPLOAD_BATCH_SIZE);
          const stream = await addUploadsAction({
            uploadUrls: nextUrls,
            uploadTitles: nextTitles,
            uploadOriginalFileNames: nextOriginals,
            uploadOverwriteMediaIds: nextUrls.map(url =>
              metadataByUrl[url]?.overwriteMediaId),
            uploadOverwriteTargetUrls: nextUrls.map(url =>
              metadataByUrl[url]?.overwriteTargetUrls),
            uploadPreferredFileNameBases: nextUrls.map(url =>
              metadataByUrl[url]?.preferredFileNameBase),
            takenAtLocal: generateLocalPostgresString(),
            takenAtNaiveLocal: generateLocalNaivePostgresString(),
            shouldRevalidateAllKeysAndPaths: pendingUrls.length === 0,
          });

          for await (const data of readStreamableValue(stream)) {
            if (cancelled) { return; }
            setUrlAddStatuses(current => current.map(status =>
              status.url === data?.url
                ? {
                  ...status,
                  status: status.status !== 'added'
                    ? data.status
                    : 'added',
                  statusMessage: data.statusMessage,
                  progress: data.progress,
                }
                : status,
            ));
            if (data?.status === 'added') {
              addedUrls.push(data.url);
            }
          }

          await sleep(250);
        }

        if (cancelled) { return; }
        setIsAdding(false);
        if (setUploadState) {
          const currentMetadata = uploadState.uploadMetadataByUrl ?? {};
          const remainingMetadata = { ...currentMetadata };
          for (const url of addedUrls) {
            delete remainingMetadata[url];
          }
          setUploadState({ uploadMetadataByUrl: remainingMetadata });
        }
        router.refresh();
      } catch (error: any) {
        if (cancelled) { return; }
        const message = error?.message || 'Processing failed';
        setIsAdding(false);
        setUrlAddStatuses(current => current.map(status =>
          status.status === 'added'
            ? status
            : {
              ...status,
              status: 'error',
              statusMessage: message,
            },
        ));
      }
    };

    void runAutoAdd();

    return () => {
      cancelled = true;
    };
  }, [
    autoAdd,
    autoAddSignature,
    isAdding,
    router,
    setUploadState,
    uploadOriginalFileNames,
    uploadState.uploadMetadataByUrl,
    uploadTitles,
    uploadUrls,
  ]);

  useEffect(() => {
    if (!autoAdd || isAdding) { return; }

    const interval = window.setInterval(() => {
      router.refresh();
    }, AUTO_SYNC_POLL_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [autoAdd, isAdding, router]);

  return (
    <div className="space-y-4">
      {autoAddStatusText &&
        <div className="text-sm text-dim">
          {autoAddStatusText}
        </div>}
      {clientUploadStatuses.length > 0 &&
        <AdminUploadsTable {...{
          hideManualActions: true,
          isAdding,
          urlAddStatuses: clientUploadStatuses,
          isDeleting,
        }} />}
      {!autoAdd && (urls.length > 1 || isAdding) &&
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
        hideManualActions: autoAdd,
        isAdding,
        urlAddStatuses,
        setUrlAddStatuses,
        isDeleting,
        setIsDeleting,
      }} />
    </div>
  );
}
