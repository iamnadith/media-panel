'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { Media } from '@/media';
import AdminChildPage from '@/components/AdminChildPage';
import AdminMediaTable from './AdminMediaTable';
import AdminUploadsTable from './AdminUploadsTable';
import ErrorNote from '@/components/ErrorNote';
import LoaderButton from '@/components/primitives/LoaderButton';
import Note from '@/components/Note';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { PATH_ADMIN_MEDIA } from '@/app/path';
import {
  StorageListResponse,
  getFileNamePartsFromStorageUrl,
} from '@/platforms/storage';
import { UrlAddStatus } from './AdminUploadsClient';
import { processUploadToMedia } from './upload/process';
import { useAppState } from '@/app/AppState';
import { useAppText } from '@/i18n/state/client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LuListChecks, LuScanLine } from 'react-icons/lu';

type RunResponse = {
  processed?: number
  claimed?: number
  remaining?: number
  error?: string
};

const callWorker = (): Promise<RunResponse> =>
  fetch('/api/transcode/run?limit=1', { cache: 'no-store' })
    .then(res => res.json())
    .catch(() => ({ error: 'Network error' }));

const retryFailedMediaProcessing = (): Promise<{
  updated?: number
  remaining?: number
  error?: string
}> =>
  fetch('/api/transcode/retry-failed?minutes=0', { cache: 'no-store' })
    .then(res => res.json())
    .catch(() => ({ error: 'Network error' }));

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
  remainingInitial,
  detectedUploads,
  hasAiTextGeneration,
}: {
  photos: Media[]
  remainingInitial: number
  detectedUploads: StorageListResponse
  hasAiTextGeneration: boolean
}) {
  const appText = useAppText();
  const router = useRouter();
  const { uploadState, setUploadState } = useAppState();
  const { clientUploads } = uploadState;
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
  const allDetectedUploadsSignature = useMemo(
    () => allDetectedUploads.map(({ url }) => url).join('|'),
    [allDetectedUploads],
  );
  const [isRunning, setIsRunning] =
    useState(remainingInitial > 0 || allDetectedUploads.length > 0);
  const [remaining, setRemaining] = useState(remainingInitial);
  const [processed, setProcessed] = useState(0);
  const [error, setError] = useState('');
  const [isRetryingFailed, setIsRetryingFailed] = useState(false);
  const [registered, setRegistered] = useState(0);
  const [registrationKick, setRegistrationKick] = useState(0);
  const [registrationError, setRegistrationError] = useState('');
  const [queuedPhotos, setQueuedPhotos] = useState(photos);
  const [detectedStatuses, setDetectedStatuses] = useState<UrlAddStatus[]>(
    () => allDetectedUploads.map(upload =>
      createDetectedUploadStatus(upload, metadataByUrl)),
  );
  const timerRef = useRef<number | undefined>(undefined);
  const tickRef = useRef<() => void>(() => undefined);
  const registrationTimerRef = useRef<number | undefined>(undefined);
  const isRegisteringRef = useRef(false);
  const detectedStatusesRef = useRef<UrlAddStatus[]>(detectedStatuses);
  const metadataByUrlRef = useRef(metadataByUrl);
  const remainingRef = useRef(remaining);
  const displayedPhotos = queuedPhotos;

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  };
  const stopRegistrationTimer = () => {
    if (registrationTimerRef.current) {
      window.clearTimeout(registrationTimerRef.current);
      registrationTimerRef.current = undefined;
    }
  };

  const tick = useCallback(async () => {
    if (detectedStatusesRef.current.some(({ status }) =>
      status === 'waiting' || status === 'adding')) {
      timerRef.current = window.setTimeout(() => tickRef.current(), 500);
      return;
    }

    const response = await callWorker();
    if (response.error) {
      setError(response.error);
      setIsRunning(false);
      return;
    }

    setError('');
    setProcessed(count => count + (response.processed || 0));
    if (typeof response.remaining === 'number') {
      setRemaining(response.remaining);
    }
    if (response.claimed || response.processed) {
      setQueuedPhotos(current => current.slice(1));
    }
    router.refresh();

    if (response.remaining && response.remaining > 0) {
      timerRef.current = window.setTimeout(() => tickRef.current(), 350);
    } else {
      setIsRunning(false);
    }
  }, [router]);

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    setQueuedPhotos(photos);
  }, [photos]);

  useEffect(() => {
    setRemaining(remainingInitial);
  }, [remainingInitial]);

  useEffect(() => {
    detectedStatusesRef.current = detectedStatuses;
  }, [detectedStatuses]);

  useEffect(() => {
    metadataByUrlRef.current = metadataByUrl;
  }, [metadataByUrl]);

  useEffect(() => {
    remainingRef.current = remaining;
  }, [remaining]);

  useEffect(() => {
    setDetectedStatuses(current => {
      const currentByUrl = new Map(current.map(status => [status.url, status]));
      return allDetectedUploads.map(upload => ({
        ...createDetectedUploadStatus(upload, metadataByUrl),
        ...currentByUrl.get(upload.url),
      }));
    });
  // Refresh detected files only when the detected URL set changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDetectedUploadsSignature]);

  useEffect(() => {
    if (!isRunning || isRegisteringRef.current) { return; }
    const upload = detectedStatusesRef.current.find(({ status }) =>
      status === 'waiting');
    if (!upload) { return; }

    let cancelled = false;
    isRegisteringRef.current = true;

    const runRegistration = async () => {
      const uploadTitle = upload.draftTitle ||
        deriveTitleFromFileName(upload.originalFileName || upload.fileName);
      const currentMetadataByUrl = metadataByUrlRef.current;
      const uploadOriginalFileName =
        currentMetadataByUrl[upload.url]?.originalFileName ??
        upload.originalFileName ??
        upload.fileName;

      setRegistrationError('');
      setDetectedStatuses(current => current.map(status =>
        status.url === upload.url
          ? {
            ...status,
            status: 'adding',
            statusMessage: 'Registering media',
            draftTitle: uploadTitle,
            fileName: uploadOriginalFileName,
          }
          : status,
      ));
      setUploadState?.(currentUploadState => ({
        clientUploads: currentUploadState.clientUploads.map(clientUpload =>
          clientUpload.uploadedUrl === upload.url
            ? {
              ...clientUpload,
              status: 'processing',
              statusMessage: 'Registering media',
            }
            : clientUpload),
      }));

      const result = await processUploadToMedia({
        url: upload.url,
        title: uploadTitle,
        originalFileName: uploadOriginalFileName,
        metadata: currentMetadataByUrl[upload.url],
        isCancelled: () => cancelled,
        onUpdate: data => {
          if (cancelled) { return; }
          setDetectedStatuses(current => current.map(status =>
            status.url === upload.url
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
        },
      });

      if (cancelled) { return; }

      if (result.status === 'error') {
        setRegistrationError(result.statusMessage);
        setDetectedStatuses(current => current.map(status =>
          status.url === upload.url
            ? {
              ...status,
              status: 'error',
              statusMessage: result.statusMessage,
              progress: 1,
            }
            : status,
        ));
        setUploadState?.(currentUploadState => ({
          clientUploads: currentUploadState.clientUploads.map(clientUpload =>
            clientUpload.uploadedUrl === upload.url
              ? {
                ...clientUpload,
                status: 'error',
                statusMessage: result.statusMessage,
              }
              : clientUpload),
        }));
      } else {
        setRegistered(count => count + 1);
        setDetectedStatuses(current => current.map(status =>
          status.url === upload.url
            ? {
              ...status,
              status: 'added',
              statusMessage: 'Registered',
              progress: 1,
            }
            : status,
        ));
        window.setTimeout(() => {
          setDetectedStatuses(current =>
            current.filter(status => status.url !== upload.url));
          setUploadState?.(currentUploadState => {
            const updatedMetadata = {
              ...(currentUploadState.uploadMetadataByUrl ?? {}),
            };
            delete updatedMetadata[upload.url];
            const updatedClientUploads =
              currentUploadState.clientUploads.filter(clientUpload =>
                clientUpload.uploadedUrl !== upload.url);
            return {
              clientUploads: updatedClientUploads,
              uploadMetadataByUrl: updatedMetadata,
            };
          });
        }, 2000);
        router.refresh();
      }

      isRegisteringRef.current = false;
      setRegistrationKick(count => count + 1);
      registrationTimerRef.current = window.setTimeout(() => {
        if (isRunning) {
          const hasRegistrationWork = detectedStatusesRef.current.some(
            ({ status }) => status === 'waiting',
          );
          if (!hasRegistrationWork && remainingRef.current > 0) {
            tickRef.current();
          }
        }
      }, 500);
    };

    void runRegistration();

    return () => {
      cancelled = true;
      stopRegistrationTimer();
    };
  }, [
    isRunning,
    registrationKick,
    router,
    setUploadState,
  ]);

  useEffect(() => {
    if (!isRunning) {
      stopTimer();
      stopRegistrationTimer();
      return;
    }

    tick();
    return () => {
      stopTimer();
      stopRegistrationTimer();
    };
  }, [isRunning, tick]);

  const retryFailed = useCallback(async () => {
    setIsRetryingFailed(true);
    const response = await retryFailedMediaProcessing();
    if (response.error) {
      setError(response.error);
      setIsRetryingFailed(false);
      return;
    }
    setError('');
    if (typeof response.remaining === 'number') {
      setRemaining(response.remaining);
    }
    setIsRetryingFailed(false);
    setIsRunning(true);
    router.refresh();
  }, [router]);

  const activeDetectedCount = detectedStatuses
    .filter(({ status }) => status !== 'added').length;
  const failedPhotos = displayedPhotos
    .filter(photo => photo.transcodeStatus === 'failed').length;

  return (
    <AdminChildPage
      backLabel={appText.photo.photoPlural}
      backPath={PATH_ADMIN_MEDIA}
      breadcrumb={<ResponsiveText shortText="Processing">
        Processing ({remaining + activeDetectedCount})
      </ResponsiveText>}
      accessory={<div className="flex gap-2">
        <LoaderButton
          primary
          onClick={() => setIsRunning(true)}
          disabled={
            isRunning ||
            (remaining === 0 && activeDetectedCount === 0)
          }
        >
          Start
        </LoaderButton>
        <LoaderButton
          onClick={() => setIsRunning(false)}
          disabled={!isRunning}
        >
          Stop
        </LoaderButton>
        <LoaderButton
          onClick={retryFailed}
          isLoading={isRetryingFailed}
          disabled={failedPhotos === 0}
        >
          Retry Failed
        </LoaderButton>
      </div>}
    >
      <div className="space-y-6">
        {error && <ErrorNote>
          <span className="font-bold">Processing failed:</span> {error}
        </ErrorNote>}
        {registrationError && <ErrorNote>
          <span className="font-bold">Registration failed:</span>
          {' '}
          {registrationError}
        </ErrorNote>}
        <Note color="blue" icon={<LuListChecks size={18} />}>
          <div className="space-y-1.5">
            <div className="font-bold">
              {isRunning
                ? 'Processing queue is running'
                : 'Processing queue is paused'}
            </div>
            <div>
              Detected: {activeDetectedCount}.
              {' '}
              Registered this session: {registered}.
              {' '}
              Pending: {remaining}. Processed this session: {processed}.
              {' '}
              Failed: {failedPhotos}.
            </div>
          </div>
        </Note>
        {detectedStatuses.length > 0 &&
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold">
              <LuScanLine size={16} />
              Detected uploads and registration queue
            </div>
            <AdminUploadsTable
              hideManualActions
              isAdding={isRunning}
              urlAddStatuses={detectedStatuses}
              setUrlAddStatuses={setDetectedStatuses}
              isDeleting={false}
            />
          </div>}
        <AdminMediaTable
          photos={displayedPhotos}
          photoIdsSyncing={[]}
          hasAiTextGeneration={hasAiTextGeneration}
          canEdit={false}
          canDelete={false}
          dateType="createdAt"
          shouldScrollIntoViewOnExternalSync
          updateMode
        />
      </div>
    </AdminChildPage>
  );
}
