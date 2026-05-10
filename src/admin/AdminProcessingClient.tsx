'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { Media } from '@/media';
import AdminChildPage from '@/components/AdminChildPage';
import AdminMediaTable from './AdminMediaTable';
import AdminUploadsTable from './AdminUploadsTable';
import {
  StorageListResponse,
  getFileNamePartsFromStorageUrl,
} from '@/platforms/storage';
import { UrlAddStatus } from './AdminUploadsClient';
import { useAppState } from '@/app/AppState';
import { useEffect, useMemo, useState } from 'react';
import { LuScanLine } from 'react-icons/lu';
import { isAutoAddProcessingUrl } from './upload/auto-add';

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ? fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';

const REGISTRATION_PENDING_STATUS_MESSAGES = new Set([
  'Detected',
  'Registering',
  'Registering media',
  'Queued',
  'Queued for processing',
  'Queued for background registration',
  'Queued for background processing',
  'Already added',
]);

const createDetectedUploadStatus = (
  upload: StorageListResponse[number],
  metadataByUrl: Record<
    string,
    { title?: string, originalFileName?: string } | undefined
  > = {},
): UrlAddStatus => {
  const fileName = getFileNamePartsFromStorageUrl(upload.url).fileName ||
    upload.fileName;
  return {
    ...upload,
    fileName,
    originalFileName: metadataByUrl[upload.url]?.originalFileName,
    draftTitle: metadataByUrl[upload.url]?.title ??
      deriveTitleFromFileName(
        metadataByUrl[upload.url]?.originalFileName ?? fileName,
      ),
    status: 'waiting',
    statusMessage: 'Detected',
  };
};

export default function AdminProcessingClient({
  photos,
  detectedUploads,
  knownMediaReferences,
  hasAiTextGeneration,
}: {
  photos: Media[]
  detectedUploads: StorageListResponse
  knownMediaReferences: {
    url: string
    posterUrl: string | null
    previewUrl: string | null
  }[]
  hasAiTextGeneration: boolean
}) {
  const { uploadState, setUploadState } = useAppState();
  const { clientUploads } = uploadState;
  const knownMediaKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const reference of knownMediaReferences) {
      const urls = [
        reference.url,
        reference.posterUrl,
        reference.previewUrl,
      ].filter(Boolean) as string[];
      for (const url of urls) {
        keys.add(url);
        const { fileNameBase } = getFileNamePartsFromStorageUrl(url);
        if (fileNameBase) {
          keys.add(`base:${fileNameBase.toLowerCase()}`);
        }
      }
    }
    return keys;
  }, [knownMediaReferences]);
  const pendingMediaKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const photo of photos) {
      const urls = [
        photo.url,
        photo.posterUrl,
        photo.previewUrl,
      ].filter(Boolean) as string[];
      for (const url of urls) {
        keys.add(url);
        const { fileNameBase } = getFileNamePartsFromStorageUrl(url);
        if (fileNameBase) {
          keys.add(`base:${fileNameBase.toLowerCase()}`);
        }
      }
    }
    return keys;
  }, [photos]);
  const metadataByUrl = useMemo(
    () => uploadState.uploadMetadataByUrl ?? {},
    [uploadState.uploadMetadataByUrl],
  );
  const detectedUploadUrlSet = useMemo(
    () => new Set(detectedUploads.map(({ url }) => url)),
    [detectedUploads],
  );
  const allDetectedUploads = useMemo(() => {
    const detectedByUrl = new Map<string, StorageListResponse[number]>();
    for (const upload of detectedUploads) {
      detectedByUrl.set(upload.url, upload);
    }
    for (const upload of clientUploads) {
      if (!upload.uploadedUrl) { continue; }
      detectedByUrl.set(upload.uploadedUrl, {
        url: upload.uploadedUrl,
        fileName: upload.fileName,
        uploadedAt: new Date(upload.createdAt),
      });
    }
    return Array.from(detectedByUrl.values());
  }, [clientUploads, detectedUploads]);
  const [queuedPhotos, setQueuedPhotos] = useState(photos);
  const detectedStatuses = useMemo(() => allDetectedUploads.map(upload => {
    const { fileNameBase } = getFileNamePartsFromStorageUrl(upload.url);
    const uploadBaseKey = fileNameBase
      ? `base:${fileNameBase.toLowerCase()}`
      : undefined;
    if (
      knownMediaKeys.has(upload.url) ||
      pendingMediaKeys.has(upload.url) ||
      (uploadBaseKey && knownMediaKeys.has(uploadBaseKey))
      || (uploadBaseKey && pendingMediaKeys.has(uploadBaseKey))
    ) {
      return undefined;
    }
    const matchingClientUpload = clientUploads.find(clientUpload =>
      clientUpload.uploadedUrl === upload.url);
    const baseStatus = createDetectedUploadStatus(upload, metadataByUrl);
    if (!matchingClientUpload) { return baseStatus; }
    return {
      ...baseStatus,
      status:
        matchingClientUpload.status === 'error'
          ? 'error'
          : (
            matchingClientUpload.statusMessage === 'Registering media' ||
            matchingClientUpload.statusMessage === 'Registering'
          )
            ? 'adding'
            : 'waiting',
      statusMessage: matchingClientUpload.statusMessage ??
        baseStatus.statusMessage,
      progress: matchingClientUpload.progress,
      clientUploadId: matchingClientUpload.id,
    } satisfies UrlAddStatus;
  }).filter(Boolean) as UrlAddStatus[], [
    allDetectedUploads,
    clientUploads,
    knownMediaKeys,
    metadataByUrl,
    pendingMediaKeys,
  ]);
  const displayedPhotos = queuedPhotos;

  useEffect(() => {
    setQueuedPhotos(photos);
  }, [photos]);

  useEffect(() => {
    const activeClientUploadUrls = new Set(
      clientUploads
        .map(upload => upload.uploadedUrl)
        .filter((url): url is string => Boolean(url)),
    );
    const staleClientUploadIds = new Set(
      clientUploads
        .filter(upload => {
          const uploadedUrl = upload.uploadedUrl;
          if (!uploadedUrl) { return false; }
          const { fileNameBase } = getFileNamePartsFromStorageUrl(uploadedUrl);
          const baseKey = fileNameBase
            ? `base:${fileNameBase.toLowerCase()}`
            : undefined;
          const matchesMedia =
            knownMediaKeys.has(uploadedUrl) ||
            (baseKey ? knownMediaKeys.has(baseKey) : false);
          if (matchesMedia) { return true; }
          if (detectedUploadUrlSet.has(uploadedUrl)) { return false; }
          return (
            upload.status === 'processing' &&
            REGISTRATION_PENDING_STATUS_MESSAGES.has(
              upload.statusMessage ?? 'Detected',
            ) &&
            !isAutoAddProcessingUrl(uploadedUrl)
          );
        })
        .map(upload => upload.id),
    );
    const staleMetadataUrls = Object.keys(metadataByUrl).filter(url => {
      if (activeClientUploadUrls.has(url)) { return false; }
      const { fileNameBase } = getFileNamePartsFromStorageUrl(url);
      const baseKey = fileNameBase
        ? `base:${fileNameBase.toLowerCase()}`
        : undefined;
      if (
        knownMediaKeys.has(url) ||
        (baseKey ? knownMediaKeys.has(baseKey) : false)
      ) {
        return true;
      }
      return !detectedUploadUrlSet.has(url) && !isAutoAddProcessingUrl(url);
    });

    if (staleClientUploadIds.size === 0 && staleMetadataUrls.length === 0) {
      return;
    }

    setUploadState?.(currentState => {
      const nextClientUploads = currentState.clientUploads.filter(upload =>
        !staleClientUploadIds.has(upload.id));
      const nextMetadata = {
        ...(currentState.uploadMetadataByUrl ?? {}),
      };
      staleMetadataUrls.forEach(url => {
        delete nextMetadata[url];
      });
      return {
        clientUploads: nextClientUploads,
        uploadMetadataByUrl: nextMetadata,
        isUploading: nextClientUploads.some(upload =>
          upload.status === 'queued' || upload.status === 'uploading'),
      };
    });
  }, [
    clientUploads,
    detectedUploadUrlSet,
    knownMediaKeys,
    metadataByUrl,
    setUploadState,
  ]);

  const registeringStatuses = detectedStatuses.filter(({ status }) =>
    status === 'waiting' || status === 'adding' || status === 'error');
  const hasRegisteringStatuses = registeringStatuses.length > 0;

  return (
    <AdminChildPage>
      <div className="space-y-4">
        {hasRegisteringStatuses &&
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <LuScanLine size={16} />
              Registering files
            </div>
            <AdminUploadsTable
              hideManualActions
              isAdding={false}
              urlAddStatuses={registeringStatuses}
              isDeleting={false}
            />
          </div>}
        {hasRegisteringStatuses && <div className="border-t border-medium my-1" />}
        <AdminMediaTable
          photos={displayedPhotos}
          photoIdsSyncing={[]}
          hasAiTextGeneration={hasAiTextGeneration}
          canEdit={false}
          canDelete={false}
          dateType="createdAt"
          shouldScrollIntoViewOnExternalSync
          updateMode
          showStatusLabel
        />
      </div>
    </AdminChildPage>
  );
}
