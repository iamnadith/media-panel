'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Modal from '@/components/Modal';
import Spinner from '@/components/Spinner';
import { useAppState } from '@/app/AppState';
import type { Media } from '@/media';
import {
  getMediaQuickEditDataAction,
} from '@/media/actions';
import { toastSuccess } from '@/toast';

const loadQuickEditor = async (mediaId: string) => {
  const [data, { default: MediaForm }, { convertMediaToFormData }] =
    await Promise.all([
      getMediaQuickEditDataAction(mediaId),
      import('@/media/form/MediaForm'),
      import('@/media/form'),
    ]);
  return { data, MediaForm, convertMediaToFormData };
};

type QuickEditAttempt = { mediaId: string, attempt: number } & (
  { editor: Awaited<ReturnType<typeof loadQuickEditor>> } | { failed: true }
);

export default function AdminMediaQuickEditModal({
  photo,
  onClose,
  onUpdated,
}: {
  photo: Media
  onClose: () => void
  onUpdated?: () => void
}) {
  const router = useRouter();
  const { registerAdminUpdate } = useAppState();
  const [result, setResult] = useState<QuickEditAttempt>();
  const [attempt, setAttempt] = useState(0);
  const [isPending, setIsPending] = useState(false);
  const current = result?.mediaId === photo.id && result.attempt === attempt
    ? result : undefined;

  useEffect(() => {
    let cancelled = false;
    void loadQuickEditor(photo.id)
      .then(editor => {
        if (!cancelled) { setResult({ mediaId: photo.id, attempt, editor }); }
      })
      .catch(error => {
        console.error(error);
        if (!cancelled) { setResult({ mediaId: photo.id, attempt, failed: true }); }
      });
    return () => { cancelled = true; };
  }, [attempt, photo.id]);
  const editor = current && 'editor' in current ? current.editor : undefined;
  const { MediaForm, data, convertMediaToFormData } = editor ?? {};

  return (
    <Modal
      onClose={() => {
        if (!isPending) { onClose(); }
      }}
      anchor="top"
      className="max-h-[calc(100dvh-1rem)]! w-[calc(100vw-1rem)]!
        overflow-y-auto sm:w-[min(720px,94vw)]!"
      noPadding
    >
      <div className="p-4 sm:p-6">
        <div className="mb-5 space-y-1">
          <h2 className="text-lg font-semibold">Quick Edit</h2>
          <p className="text-sm text-dim">
            Update the media details without leaving this page.
          </p>
        </div>
        {!current && (
          <div className="flex min-h-48 items-center justify-center gap-2
            text-sm text-dim">
            <Spinner size={16} />
            Loading media details
          </div>
        )}
        {current && 'failed' in current && (
          <div className="space-y-3 py-8 text-center">
            <p className="text-sm text-error">Unable to load media details.</p>
            <button
              type="button"
              className="button"
              onClick={() => setAttempt(value => value + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {data && MediaForm && convertMediaToFormData && (
          <MediaForm
            type="edit"
            inlineEdit
            compactEdit
            visibleSectionNames={['text']}
            initialMediaForm={convertMediaToFormData(photo)}
            photoAlbumTitles={data.photoAlbumTitles}
            albums={data.albums}
            uniqueTags={data.uniqueTags}
            uniqueCategories={data.uniqueCategories}
            uniqueStudios={data.uniqueStudios}
            uniquePerformers={data.uniquePerformers}
            uniqueContentTypes={data.uniqueContentTypes}
            excludeFields={['visibility']}
            onCancel={onClose}
            onFormStatusChange={setIsPending}
            onUpdated={() => {
              toastSuccess('Media updated');
              registerAdminUpdate?.();
              onUpdated?.();
              router.refresh();
              onClose();
            }}
          />
        )}
      </div>
    </Modal>
  );
}
