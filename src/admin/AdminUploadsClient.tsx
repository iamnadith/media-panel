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
  originalFileName?: string
  status?: 'uploading' | 'waiting' | 'adding' | 'added' | 'error'
  statusMessage?: string
  draftTitle?: string
  progress?: number
  isClientUpload?: boolean
};

const AUTO_SYNC_POLL_INTERVAL_MS = 10000;
const ACTIVE_UPLOAD_POLL_INTERVAL_MS = 1500;
const GENERATED_MEDIA_ID_PATTERN = /^\d{12}$/;
const AUTO_ADD_PROCESSING_STORAGE_KEY = 'media-panel:auto-add-processing';
const AUTO_ADD_PROCESSING_TTL_MS = 30 * 60 * 1000;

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

const readAutoAddProcessingMap = () => {
  try {
    const raw = window.localStorage.getItem(AUTO_ADD_PROCESSING_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, number> : {};
    const now = Date.now();
    return Object.fromEntries(
      Object.entries(parsed).filter(([, startedAt]) =>
        now - startedAt < AUTO_ADD_PROCESSING_TTL_MS),
    );
  } catch {
    return {};
  }
};

const writeAutoAddProcessingMap = (map: Record<string, number>) => {
  window.localStorage.setItem(
    AUTO_ADD_PROCESSING_STORAGE_KEY,
    JSON.stringify(map),
  );
};

const isAutoAddProcessingUrl = (url: string) =>
  Boolean(readAutoAddProcessingMap()[url]);

const markAutoAddProcessingUrl = (url: string) => {
  writeAutoAddProcessingMap({
    ...readAutoAddProcessingMap(),
    [url]: Date.now(),
  });
};

const clearAutoAddProcessingUrl = (url: string) => {
  const { [url]: _cleared, ...remaining } = readAutoAddProcessingMap();
  writeAutoAddProcessingMap(remaining);
};

const dedupeUploadStatuses = (statuses: UrlAddStatus[]) => {
  const statusRank = {
    adding: 5,
    waiting: 4,
    uploading: 3,
    error: 2,
    added: 1,
  } satisfies Record<NonNullable<UrlAddStatus['status']>, number>;

  const byUrl = new Map<string, UrlAddStatus>();
  for (const status of statuses) {
    const existing = byUrl.get(status.url);
    if (!existing) {
      byUrl.set(status.url, status);
      continue;
    }

    const existingRank = existing.status ? statusRank[existing.status] : 0;
    const statusRankValue = status.status ? statusRank[status.status] : 0;
    byUrl.set(status.url, statusRankValue > existingRank
      ? { ...existing, ...status }
      : { ...status, ...existing });
  }
  return Array.from(byUrl.values());
};

const mergeUploadStatusWithDefaults = (
  upload: UrlAddStatus,
  current?: UrlAddStatus,
): UrlAddStatus => {
  if (!current) { return upload; }

  const storageFallbackTitle = deriveTitleFromFileName(
    getDisplayFileName(upload.url, upload.fileName),
  );
  const shouldReplaceCurrentTitle =
    !current.draftTitle ||
    (
      Boolean(upload.draftTitle) &&
      current.draftTitle === storageFallbackTitle &&
      current.draftTitle !== upload.draftTitle
    ) ||
    (
      Boolean(upload.draftTitle) &&
      GENERATED_MEDIA_ID_PATTERN.test(current.draftTitle)
    );
  const shouldReplaceCurrentOriginalFileName =
    Boolean(upload.originalFileName) &&
    !current.originalFileName;

  return {
    ...upload,
    ...current,
    originalFileName: shouldReplaceCurrentOriginalFileName
      ? upload.originalFileName
      : current.originalFileName,
    draftTitle: shouldReplaceCurrentTitle
      ? upload.draftTitle
      : current.draftTitle,
  };
};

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
    fileName: getDisplayFileName(item.url, item.fileName),
    originalFileName: metadataByUrl[item.url]?.originalFileName,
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
            originalFileName: upload.fileName,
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
            originalFileName: upload.fileName,
            draftTitle: deriveTitleFromFileName(upload.fileName),
            status: 'waiting' as const,
            statusMessage: 'Processing',
          }];
        });
        return dedupeUploadStatuses([
          ...completedStatuses,
          ...restoredStatuses,
          ...current,
        ]);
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
      originalFileName: upload.fileName,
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
      setUrlAddStatuses(current => {
        const storageUrlSet = new Set(urlsWithDefaults.map(({ url }) => url));
        const mergedStorageUploads = urlsWithDefaults.map(upload =>
          mergeUploadStatusWithDefaults(
            upload,
            current.find(({ url }) => url === upload.url),
          ));
        const clientOnlyUploads = current.filter(({ url, status }) =>
          !storageUrlSet.has(url) &&
          (status === 'waiting' || status === 'adding' || status === 'error'));
        return dedupeUploadStatuses([
          ...clientOnlyUploads,
          ...mergedStorageUploads,
        ]);
      });
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [urlsWithDefaultsSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  const uploadUrls = useMemo(() => urlAddStatuses
    .map(({ url }) => url), [urlAddStatuses]);
  const uploadTitles = useMemo(() => urlAddStatuses
    .map(({ draftTitle }) => draftTitle ?? ''), [urlAddStatuses]);
  const uploadOriginalFileNames = useMemo(() => urlAddStatuses
    .map(({ originalFileName, fileName }) => originalFileName || fileName || undefined),
  [urlAddStatuses]);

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
  useEffect(() => {
    if (!autoAdd || isAdding || uploadUrls.length === 0) { return; }

    const metadataByUrl = uploadState.uploadMetadataByUrl ?? {};
    let cancelled = false;

    const runAutoAdd = async () => {
      const upload = urlAddStatusesRef.current.find(({ status, url }) =>
        status !== 'adding' &&
        status !== 'added' &&
        status !== 'error' &&
        !isAutoAddProcessingUrl(url));
      if (!upload) { return; }
      const uploadTitle = titleForUpload(
        upload.url,
        upload.fileName,
        metadataByUrl,
      );
      const uploadOriginalFileName =
        metadataByUrl[upload.url]?.originalFileName ??
        upload.originalFileName ??
        upload.fileName;

      setIsAdding(true);
      markAutoAddProcessingUrl(upload.url);
      setUrlAddStatuses(current => current.map(status =>
        status.url === upload.url
          ? {
            ...status,
            status: 'adding',
            statusMessage: 'Processing',
            draftTitle: uploadTitle,
            fileName: uploadOriginalFileName,
          }
          : status,
      ));

      try {
        const stream = await addUploadsAction({
          uploadUrls: [upload.url],
          uploadTitles: [uploadTitle],
          uploadOriginalFileNames: [uploadOriginalFileName],
          uploadOverwriteMediaIds: [metadataByUrl[upload.url]?.overwriteMediaId],
          uploadOverwriteTargetUrls: [
            metadataByUrl[upload.url]?.overwriteTargetUrls,
          ],
          uploadPreferredFileNameBases: [
            metadataByUrl[upload.url]?.preferredFileNameBase,
          ],
          takenAtLocal: generateLocalPostgresString(),
          takenAtNaiveLocal: generateLocalNaivePostgresString(),
          shouldRevalidateAllKeysAndPaths: true,
        });

        for await (const data of readStreamableValue(stream)) {
          if (cancelled) { return; }
          setUrlAddStatuses(current => current.map(status =>
            status.url === data?.url
              ? {
                ...status,
                draftTitle: uploadTitle,
                fileName: uploadOriginalFileName,
                status: data.status,
                statusMessage: data.statusMessage,
                progress: data.progress,
              }
              : status,
          ));
        }

        if (cancelled) { return; }
        clearAutoAddProcessingUrl(upload.url);
        setUrlAddStatuses(current => current.map(status =>
          status.url === upload.url
            ? {
              ...status,
              draftTitle: uploadTitle,
              fileName: uploadOriginalFileName,
              status: 'added',
              statusMessage: 'Added',
              progress: 1,
            }
            : status,
        ));
        await sleep(250);
        setIsAdding(false);
        const remainingStatuses = urlAddStatusesRef.current
          .filter(({ url }) => url !== upload.url);
        urlAddStatusesRef.current = remainingStatuses;
        setUrlAddStatuses(remainingStatuses);
        if (setUploadState) {
          const currentMetadata = uploadState.uploadMetadataByUrl ?? {};
          const remainingMetadata = { ...currentMetadata };
          delete remainingMetadata[upload.url];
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
        clearAutoAddProcessingUrl(upload.url);
        const message = error?.message || 'Processing failed';
        setIsAdding(false);
        setUrlAddStatuses(current => current.map(status =>
          status.url === upload.url
            ? {
              ...status,
              status: 'error',
              statusMessage: message,
            }
            : {
              ...status,
              status: status.status === 'adding' ? 'waiting' : status.status,
            }
        ));
      }
    };

    void runAutoAdd();

    return () => {
      cancelled = true;
    };
  }, [
    autoAdd,
    isAdding,
    router,
    setUploadState,
    uploadState.uploadMetadataByUrl,
    uploadUrls,
  ]);

  useEffect(() => {
    if (!autoAdd) { return; }
    const timeout = window.setTimeout(() => {
      setUrlAddStatuses(current => current.map(status =>
        isAutoAddProcessingUrl(status.url) &&
        status.status !== 'added' &&
        status.status !== 'error'
          ? {
            ...status,
            status: status.status ?? 'waiting',
            statusMessage: status.statusMessage ?? 'Processing',
          }
          : status));
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [autoAdd, urlsWithDefaultsSignature]);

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
