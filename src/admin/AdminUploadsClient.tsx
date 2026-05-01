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
import { PATH_ADMIN_MEDIA } from '@/app/path';
import { UploadState } from './upload';

export type UrlAddStatus = StorageListItem & {
  clientUploadId?: string
  status?: 'uploading' | 'waiting' | 'adding' | 'added' | 'error'
  statusMessage?: string
  draftTitle?: string
  progress?: number
  isClientUpload?: boolean
};

const UPLOAD_BATCH_SIZE = 1;
const AUTO_SYNC_POLL_INTERVAL_MS = 10000;
const ACTIVE_UPLOAD_POLL_INTERVAL_MS = 1500;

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

const getFileExtension = (fileName?: string) =>
  fileName?.split('.').pop()?.toLowerCase();

const titleForUpload = (
  url: string,
  fallbackFileName?: string,
  metadataByUrl: Pick<UploadState, 'uploadMetadataByUrl'>['uploadMetadataByUrl'] = {},
) =>
  metadataByUrl[url]?.title ??
  deriveTitleFromFileName(metadataByUrl[url]?.originalFileName ?? fallbackFileName);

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
  const clientUploadsRef = useRef(clientUploads);
  useEffect(() => {
    clientUploadsRef.current = clientUploads;
  }, [clientUploads]);
  const metadataByUrl = uploadState.uploadMetadataByUrl ?? {};
  const urlsWithDefaults = useMemo(() => urls.map(item => ({
    ...item,
    fileName: metadataByUrl[item.url]?.originalFileName ??
      getDisplayFileName(item.url, item.fileName),
    draftTitle: titleForUpload(
      item.url,
      getDisplayFileName(item.url, item.fileName),
      metadataByUrl,
    ),
  })), [metadataByUrl, urls]);
  const urlsWithDefaultsSignature = useMemo(
    () => urlsWithDefaults.map(({ url }) => url).join('|'),
    [urlsWithDefaults],
  );

  const [urlAddStatuses, setUrlAddStatuses] =
    useState<UrlAddStatus[]>(urlsWithDefaults);
  const urlAddStatusesRef = useRef<UrlAddStatus[]>(urlsWithDefaults);
  useEffect(() => {
    urlAddStatusesRef.current = urlAddStatuses;
  }, [urlAddStatuses]);
  useEffect(() => {
    const completedClientUploads = clientUploads
      .filter(upload => upload.uploadedUrl);
    const storageItemsAvailableForRestoredRows = urls.slice();
    const completedRestoredClientUploads = clientUploads
      .flatMap(upload => {
        if (upload.uploadedUrl || !upload.previewUrl.startsWith('client-upload:')) {
          return [];
        }
        const matchedStorageItem = storageItemsAvailableForRestoredRows.find(
          (item, index) => {
          const uploadedAt = item.uploadedAt?.getTime();
          if (!uploadedAt || uploadedAt < upload.createdAt - 60_000) {
            return false;
          }
          if (getFileExtension(item.fileName) !== getFileExtension(upload.fileName)) {
            return false;
          }
          storageItemsAvailableForRestoredRows.splice(index, 1);
          return true;
          },
        );
        return matchedStorageItem
          ? [{ upload, storageItem: matchedStorageItem }]
          : [];
      });
    if (
      completedClientUploads.length === 0 &&
      completedRestoredClientUploads.length === 0
    ) { return; }

    completedClientUploads.forEach(upload =>
      upload.previewUrl.startsWith('blob:') &&
      URL.revokeObjectURL(upload.previewUrl));
    const completedClientUploadIds = new Set([
      ...completedClientUploads,
      ...completedRestoredClientUploads.map(({ upload }) => upload),
    ].map(({ id }) => id));
    const restoredMetadataByUrl = [
      ...completedClientUploads
        .filter(upload => upload.uploadedUrl)
        .map(upload => ({
          upload,
          url: upload.uploadedUrl as string,
        })),
      ...completedRestoredClientUploads.map(({ upload, storageItem }) => ({
        upload,
        url: storageItem.url,
      })),
    ].reduce(
      (metadata, { upload, url }) => ({
        ...metadata,
        [url]: {
          ...metadata[url],
          title: deriveTitleFromFileName(upload.fileName),
          originalFileName: upload.fileName,
        },
      }),
      uploadState.uploadMetadataByUrl ?? {},
    );
    const timeout = window.setTimeout(() => {
      const remainingClientUploads = clientUploadsRef.current.filter(upload =>
        !completedClientUploadIds.has(upload.id));
      setUrlAddStatuses(current => {
        const currentUrlSet = new Set(current.map(({ url }) => url));
        const completedStatuses = completedClientUploads.flatMap(upload => {
          if (!upload.uploadedUrl || currentUrlSet.has(upload.uploadedUrl)) {
            return [];
          }
          return [{
            url: upload.uploadedUrl,
            fileName: upload.fileName,
            draftTitle: deriveTitleFromFileName(upload.fileName),
            uploadedAt: new Date(upload.createdAt),
            status: 'waiting' as const,
            statusMessage: 'Processing',
          }];
        });
        const restoredStatuses = completedRestoredClientUploads.flatMap(({
          upload,
          storageItem,
        }) => {
          if (currentUrlSet.has(storageItem.url)) { return []; }
          return [{
            ...storageItem,
            fileName: upload.fileName,
            draftTitle: deriveTitleFromFileName(upload.fileName),
            status: 'waiting' as const,
            statusMessage: 'Processing',
          }];
        });
        return [
          ...completedStatuses,
          ...restoredStatuses,
          ...current,
        ];
      });
      setUploadState?.({
        clientUploads: remainingClientUploads,
        uploadMetadataByUrl: restoredMetadataByUrl,
        isUploading: remainingClientUploads.some(upload =>
          upload.status === 'queued' || upload.status === 'uploading'),
      });
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [
    clientUploads,
    setUploadState,
    uploadState.uploadMetadataByUrl,
    urls,
  ]);

  const clientUploadStatuses = useMemo<UrlAddStatus[]>(
    () => clientUploads.map(upload => ({
      clientUploadId: upload.id,
      url: upload.previewUrl,
      fileName: upload.fileName,
      status: upload.status === 'uploading'
        ? 'uploading'
        : upload.status === 'queued' || upload.status === 'processing'
          ? 'waiting'
          : 'error',
      statusMessage: upload.statusMessage ??
        (upload.status === 'uploading'
          ? 'Uploading'
          : upload.status === 'queued'
            ? 'Queued'
          : upload.status === 'processing'
            ? 'Processing'
            : 'Upload failed'),
      draftTitle: deriveTitleFromFileName(upload.fileName),
      progress: upload.progress,
      isClientUpload: true,
    })),
    [clientUploads],
  );
  const clientUploadUrlSet = useMemo(
    () => new Set(clientUploads.map(({ uploadedUrl }) => uploadedUrl)
      .filter(Boolean)),
    [clientUploads],
  );
  const visibleUrlAddStatuses = useMemo(
    () => urlAddStatuses.filter(({ url }) => !clientUploadUrlSet.has(url)),
    [clientUploadUrlSet, urlAddStatuses],
  );
  const visibleUploadStatuses = useMemo(
    () => [
      ...clientUploadStatuses,
      ...visibleUrlAddStatuses,
    ],
    [clientUploadStatuses, visibleUrlAddStatuses],
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setUrlAddStatuses(current => urlsWithDefaults.map(upload => ({
        ...upload,
        ...current.find(({ url }) => url === upload.url),
      })));
    }, 0);
    return () => window.clearTimeout(timeout);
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
        draftTitle: titleForUpload(
          status.url,
          status.fileName,
          metadataByUrl,
        ),
        fileName: metadataByUrl[status.url]?.originalFileName ??
          status.fileName,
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
                  draftTitle: titleForUpload(
                    status.url,
                    status.fileName,
                    metadataByUrl,
                  ),
                  fileName: metadataByUrl[status.url]?.originalFileName ??
                    status.fileName,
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

          nextUrls.forEach(url => {
            if (!addedUrls.includes(url)) {
              addedUrls.push(url);
            }
          });
          setUrlAddStatuses(current => current.map(status =>
            nextUrls.includes(status.url) && status.status !== 'error'
              ? {
                ...status,
                draftTitle: titleForUpload(
                  status.url,
                  status.fileName,
                  metadataByUrl,
                ),
                fileName: metadataByUrl[status.url]?.originalFileName ??
                  status.fileName,
                status: 'added',
                statusMessage: status.statusMessage ?? 'Added',
                progress: 1,
              }
              : status,
          ));

          await sleep(250);
        }

        if (cancelled) { return; }
        setIsAdding(false);
        const addedUrlSet = new Set(addedUrls);
        const remainingStatuses = urlAddStatusesRef.current
          .filter(({ url, status }) =>
            !addedUrlSet.has(url) || status === 'error');
        urlAddStatusesRef.current = remainingStatuses;
        setUrlAddStatuses(remainingStatuses);
        if (setUploadState) {
          const currentMetadata = uploadState.uploadMetadataByUrl ?? {};
          const remainingMetadata = { ...currentMetadata };
          for (const url of addedUrls) {
            delete remainingMetadata[url];
          }
          setUploadState({ uploadMetadataByUrl: remainingMetadata });
        }
        if (
          remainingStatuses.length === 0 &&
          clientUploadsRef.current.length === 0
        ) {
          router.push(PATH_ADMIN_MEDIA);
        } else {
          router.refresh();
        }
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
    clientUploads.length,
    isAdding,
    router,
    setUploadState,
    uploadOriginalFileNames,
    uploadState.uploadMetadataByUrl,
    uploadTitles,
    uploadUrls,
  ]);

  useEffect(() => {
    if (!autoAdd) { return; }
    if (isAdding && clientUploads.length === 0) { return; }

    const interval = window.setInterval(() => {
      router.refresh();
    }, clientUploads.length > 0
      ? ACTIVE_UPLOAD_POLL_INTERVAL_MS
      : AUTO_SYNC_POLL_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [autoAdd, clientUploads.length, isAdding, router]);

  return (
    <div className="space-y-4">
      {autoAddStatusText &&
        <div className="text-sm text-dim">
          {autoAddStatusText}
        </div>}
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
      {visibleUploadStatuses.length > 0
        ? <AdminUploadsTable {...{
          hideManualActions: autoAdd,
          isAdding,
          urlAddStatuses: autoAdd
            ? visibleUploadStatuses
            : urlAddStatuses,
          setUrlAddStatuses,
          isDeleting,
          setIsDeleting,
        }} />
        : <div className="text-sm text-dim">
          No uploads waiting.
        </div>}
    </div>
  );
}
