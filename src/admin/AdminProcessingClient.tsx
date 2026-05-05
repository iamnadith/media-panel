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

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ? fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';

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
  hasAiTextGeneration,
}: {
  photos: Media[]
  detectedUploads: StorageListResponse
  hasAiTextGeneration: boolean
}) {
  const { uploadState } = useAppState();
  const { clientUploads } = uploadState;
  const knownMediaKeys = useMemo(() => {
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
    for (const [url, metadata] of Object.entries(metadataByUrl)) {
      if (!url || detectedByUrl.has(url)) { continue; }
      const { fileName } = getFileNamePartsFromStorageUrl(url);
      detectedByUrl.set(url, {
        url,
        fileName: metadata?.originalFileName ?? fileName,
      });
    }
    return Array.from(detectedByUrl.values());
  }, [clientUploads, detectedUploads, metadataByUrl]);
  const [queuedPhotos, setQueuedPhotos] = useState(photos);
  const detectedStatuses = useMemo(() => allDetectedUploads.map(upload => {
    const { fileNameBase } = getFileNamePartsFromStorageUrl(upload.url);
    const uploadBaseKey = fileNameBase
      ? `base:${fileNameBase.toLowerCase()}`
      : undefined;
    if (
      knownMediaKeys.has(upload.url) ||
      (uploadBaseKey && knownMediaKeys.has(uploadBaseKey))
    ) {
      return undefined;
    }
    const matchingClientUpload = clientUploads.find(clientUpload =>
      clientUpload.uploadedUrl === upload.url);
    const baseStatus = createDetectedUploadStatus(upload, metadataByUrl);
    if (!matchingClientUpload) { return baseStatus; }
    return {
      ...baseStatus,
      status: matchingClientUpload.status === 'error'
        ? 'error'
        : matchingClientUpload.statusMessage === 'Registering media'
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
  ]);
  const displayedPhotos = queuedPhotos;

  useEffect(() => {
    setQueuedPhotos(photos);
  }, [photos]);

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
          showThumbnailStatusOverlay={false}
        />
      </div>
    </AdminChildPage>
  );
}
