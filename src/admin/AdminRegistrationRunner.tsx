'use client';

import { useAppState } from '@/app/AppState';
import { processUploadToMedia } from './upload/process';
import { useEffect, useMemo, useRef } from 'react';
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
  'Queued for worker registration',
  'Queued for background registration',
  'Queued for background processing',
  'Already added',
]);

export default function AdminRegistrationRunner() {
  const { uploadState, setUploadState } = useAppState();
  const clientUploads = uploadState.clientUploads;
  const metadataByUrl = useMemo(
    () => uploadState.uploadMetadataByUrl ?? {},
    [uploadState.uploadMetadataByUrl],
  );
  const metadataByUrlRef = useRef(metadataByUrl);
  const isRegisteringRef = useRef(false);

  useEffect(() => {
    metadataByUrlRef.current = metadataByUrl;
  }, [metadataByUrl]);

  useEffect(() => {
    if (isRegisteringRef.current) { return; }

    const nextUpload = clientUploads.find(upload =>
      upload.uploadedUrl &&
      upload.status === 'processing' &&
      REGISTRATION_PENDING_STATUS_MESSAGES.has(
        upload.statusMessage ?? 'Detected',
      ) &&
      metadataByUrl[upload.uploadedUrl] &&
      !isAutoAddProcessingUrl(upload.uploadedUrl),
    );

    if (!nextUpload?.uploadedUrl) { return; }

    let cancelled = false;
    const url = nextUpload.uploadedUrl;
    const currentMetadataByUrl = metadataByUrlRef.current;
    const metadata = currentMetadataByUrl[url];
    const originalFileName = metadata?.originalFileName ?? nextUpload.fileName;
    const title = metadata?.title ?? deriveTitleFromFileName(originalFileName);

    isRegisteringRef.current = true;
    setUploadState?.(currentUploadState => ({
      clientUploads: currentUploadState.clientUploads.map(clientUpload =>
        clientUpload.uploadedUrl === url
          ? {
            ...clientUpload,
            status: 'processing',
            statusMessage: 'Registering',
          }
          : clientUpload),
    }));

    void processUploadToMedia({
      url,
      title,
      originalFileName,
      metadata,
      isCancelled: () => cancelled,
      onUpdate: data => {
        if (cancelled) { return; }
        setUploadState?.(currentUploadState => ({
          clientUploads: currentUploadState.clientUploads.map(clientUpload =>
            clientUpload.uploadedUrl === url
              ? {
                ...clientUpload,
                status: data.status === 'error' ? 'error' : 'processing',
                statusMessage: data.statusMessage,
                progress: data.progress ?? clientUpload.progress,
              }
              : clientUpload),
        }));
      },
    }).then(result => {
      if (cancelled) { return; }
      if (result.status === 'error') {
        setUploadState?.(currentUploadState => ({
          clientUploads: currentUploadState.clientUploads.map(clientUpload =>
            clientUpload.uploadedUrl === url
              ? {
                ...clientUpload,
                status: 'error',
                statusMessage: result.statusMessage,
              }
              : clientUpload),
        }));
        return;
      }

      setUploadState?.(currentUploadState => {
        const updatedMetadata = {
          ...(currentUploadState.uploadMetadataByUrl ?? {}),
        };
        delete updatedMetadata[url];
        return {
          clientUploads: currentUploadState.clientUploads.filter(clientUpload =>
            clientUpload.uploadedUrl !== url),
          uploadMetadataByUrl: updatedMetadata,
        };
      });
    }).finally(() => {
      isRegisteringRef.current = false;
    });

    return () => {
      cancelled = true;
      isRegisteringRef.current = false;
    };
  }, [clientUploads, metadataByUrl, setUploadState]);

  return null;
}
