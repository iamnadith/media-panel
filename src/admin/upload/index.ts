export type UploadMetadata = {
  title?: string
  originalFileName?: string
  overwriteMediaId?: string
  overwriteTargetUrls?: {
    url: string
    posterUrl?: string
    previewUrl?: string
  }
  preferredFileNameBase?: string
};

export type ClientUploadStatus =
  'queued' |
  'uploading' |
  'finished' |
  'processing' |
  'error';

export type ClientUploadItem = {
  id: string
  fileName: string
  previewUrl: string
  createdAt: number
  updatedAt?: number
  uploadedUrl?: string
  progress: number
  status: ClientUploadStatus
  statusMessage?: string
  retryCount?: number
};

export interface UploadState {
  isUploading: boolean
  uploadError: string
  debugDownload?: { href: string, fileName: string }
  hideUploadPanel?: boolean
  fileUploadName: string
  fileUploadIndex: number
  filesLength: number
  clientUploads: ClientUploadItem[]
  uploadMetadataByUrl: Record<string, UploadMetadata | undefined>
}

export const INITIAL_UPLOAD_STATE: UploadState = {
  isUploading: false,
  uploadError: '',
  hideUploadPanel: false,
  fileUploadName: '',
  fileUploadIndex: 0,
  filesLength: 0,
  clientUploads: [],
  uploadMetadataByUrl: {},
};
