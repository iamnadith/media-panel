export type UploadMetadata = {
  overwritePhotoId?: string
  overwriteTargetUrls?: {
    url: string
    posterUrl?: string
    previewUrl?: string
  }
  preferredFileNameBase?: string
};

export interface UploadState {
  isUploading: boolean
  uploadError: string
  debugDownload?: { href: string, fileName: string }
  hideUploadPanel?: boolean
  fileUploadName: string
  fileUploadIndex: number
  filesLength: number
  uploadMetadataByUrl: Record<string, UploadMetadata | undefined>
}

export const INITIAL_UPLOAD_STATE: UploadState = {
  isUploading: false,
  uploadError: '',
  hideUploadPanel: false,
  fileUploadName: '',
  fileUploadIndex: 0,
  filesLength: 0,
  uploadMetadataByUrl: {},
};
