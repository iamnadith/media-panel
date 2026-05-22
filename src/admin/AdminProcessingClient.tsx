'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { Media } from '@/media';
import AdminChildPage from '@/components/AdminChildPage';
import AdminMediaTable from './AdminMediaTable';
import AdminUploadsTable from './AdminUploadsTable';
import {
  StorageListItem,
  getFileNamePartsFromStorageUrl,
} from '@/platforms/storage';
import { UrlAddStatus } from './AdminUploadsClient';
import { useAppState } from '@/app/AppState';
import { useEffect, useMemo, useState } from 'react';
import { LuScanLine } from 'react-icons/lu';

type WorkerStatus = 'detected' | 'registering' | 'registered' | 'error';
type WorkerRegistrationStatusItem = StorageListItem & {
  status: WorkerStatus
  sourceUrl?: string
  originalFileName?: string
  title?: string
  mediaId?: string
  extension?: string
  errorMessage?: string
};

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ? fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';

const createDetectedUploadStatus = (
  upload: WorkerRegistrationStatusItem,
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
    originalFileName:
      metadataByUrl[upload.url]?.originalFileName ||
      upload.originalFileName,
    draftTitle: metadataByUrl[upload.url]?.title ??
      upload.title ??
      deriveTitleFromFileName(
        metadataByUrl[upload.url]?.originalFileName ??
          upload.originalFileName ??
          fileName,
      ),
    status:
      upload.status === 'registering'
        ? 'adding'
        : upload.status === 'error'
          ? 'error'
          : upload.status === 'registered'
            ? 'added'
            : 'waiting',
    statusMessage:
      upload.status === 'registering'
        ? 'Registering'
        : upload.status === 'error'
          ? (upload.errorMessage || 'Registration failed')
          : upload.status === 'registered'
            ? 'Registered'
            : 'Detected',
  };
};

export default function AdminProcessingClient({
  photos,
  detectedUploads,
  registeringUrls,
  knownMediaReferences,
  hasAiTextGeneration,
}: {
  photos: Media[]
  detectedUploads: WorkerRegistrationStatusItem[]
  registeringUrls: string[]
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
  const registeringUrlSet = useMemo(
    () => new Set(registeringUrls),
    [registeringUrls],
  );
  const [queuedPhotos, setQueuedPhotos] = useState(photos);
  const detectedStatuses = useMemo(() => detectedUploads.map(upload => {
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
    const baseStatus = createDetectedUploadStatus(upload, metadataByUrl);
    return registeringUrlSet.has(upload.url) && baseStatus.status !== 'error'
      ? {
        ...baseStatus,
        status: 'adding',
        statusMessage: 'Registering',
      }
      : baseStatus;
  }).filter(Boolean) as UrlAddStatus[], [
    detectedUploads,
    knownMediaKeys,
    metadataByUrl,
    pendingMediaKeys,
    registeringUrlSet,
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
          return matchesMedia;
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
      return false;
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
    knownMediaKeys,
    metadataByUrl,
    setUploadState,
  ]);

  const registeringStatuses = detectedStatuses.filter(({ status }) =>
    status === 'waiting' ||
    status === 'adding' ||
    status === 'error' ||
    status === 'added');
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
