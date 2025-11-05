'use client';

import { FormEvent, useEffect, useMemo, useState, useTransition } from 'react';
import Modal from '@/components/Modal';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import FieldsetTag from '@/tag/FieldsetTag';
import LoaderButton from '@/components/primitives/LoaderButton';
import { Photo } from '@/photo';
import { convertPhotoToFormData } from '@/photo/form';
import { updatePhotoQuickMetaAction } from '@/photo/actions';
import { convertStringToArray } from '@/utility/string';
import { toastSuccess, toastWarning } from '@/toast';
import { useRouter } from 'next/navigation';
import { useAppState } from '@/app/AppState';
import { createPortal } from 'react-dom';
import { Tags } from '@/tag';
import { getUniqueTagsAction } from '@/tag/actions';

const arraysEqual = (a: string[], b: string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

export default function AdminPhotoQuickEditModal({
  photo,
  onClose,
  onUpdated,
}: {
  photo: Photo
  onClose: () => void
  onUpdated?: () => void
}) {
  const router = useRouter();
  const { registerAdminUpdate } = useAppState();
  const [isMounted, setIsMounted] = useState(false);
  const [uniqueTags, setUniqueTags] = useState<Tags>();
  const [isLoadingTags, setIsLoadingTags] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!uniqueTags) { return; }
    const currentTags = convertStringToArray(tags) ?? [];
    if (currentTags.length === 0) { return; }
    const existingTags = new Set(uniqueTags.map(({ tag }) => tag));
    const merged = [...uniqueTags];
    let hasChanges = false;
    currentTags.forEach(tagValue => {
      if (!existingTags.has(tagValue)) {
        merged.push({
          tag: tagValue,
          count: 1,
          lastModified: new Date(),
        });
        existingTags.add(tagValue);
        hasChanges = true;
      }
    });
    if (hasChanges) {
      setUniqueTags(merged);
    }
  }, [tags, uniqueTags]);

  useEffect(() => {
    let isSubscribed = true;
    setIsLoadingTags(true);
    getUniqueTagsAction()
      .then(tags => {
        if (isSubscribed) {
          setUniqueTags(tags);
        }
      })
      .catch(error => {
        console.error(error);
        setUniqueTags([]);
      })
      .finally(() => {
        if (isSubscribed) {
          setIsLoadingTags(false);
        }
      });
    return () => {
      isSubscribed = false;
    };
  }, []);

  const initialForm = useMemo(() => convertPhotoToFormData(photo), [photo]);
  const initialTitle = initialForm.title ?? '';
  const initialTags = initialForm.tags ?? '';
  const initialTagArray = useMemo(
    () => convertStringToArray(initialTags) ?? [],
    [initialTags],
  );

  const [title, setTitle] = useState(initialTitle);
  const [tags, setTags] = useState(initialTags);
  const [tagErrorMessage, setTagErrorMessage] = useState('');
  const [isPending, startTransition] = useTransition();

  const currentTagArray = convertStringToArray(tags) ?? [];
  const hasTitleChanged = title.trim() !== initialTitle.trim();
  const hasTagsChanged = !arraysEqual(initialTagArray, currentTagArray);
  const hasChanges = hasTitleChanged || hasTagsChanged;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (tagErrorMessage) {
      toastWarning(tagErrorMessage);
      return;
    }
    if (!hasChanges) {
      toastWarning('No updates to save');
      return;
    }

    startTransition(async () => {
      try {
        const result = await updatePhotoQuickMetaAction({
          photoId: photo.id,
          title,
          tags,
        });
        if (!result?.success) {
          toastWarning(result?.error ?? 'Unable to update photo');
          return;
        }
        if (result.updated) {
          toastSuccess('Photo updated');
          registerAdminUpdate?.();
          onUpdated?.();
          router.refresh();
        } else {
          toastSuccess('Photo already up to date', 2500);
        }
        onClose();
      } catch (error) {
        console.error(error);
        toastWarning('Unable to update photo');
      }
    });
  };

  if (!isMounted || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <Modal onClose={onClose}>
      <form
        className="space-y-5 p-4 sm:p-5"
        onSubmit={handleSubmit}
      >
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">
            Quick Edit
          </h2>
          <p className="text-sm text-dim">
            Update the title or tags without leaving the photo.
          </p>
        </div>
        <div className="space-y-4">
          <FieldsetWithStatus
            label="Title"
            value={title}
            onChange={setTitle}
            isModified={hasTitleChanged}
            spellCheck
            capitalize
          />
          <FieldsetTag
            tags={tags}
            tagOptions={uniqueTags}
            onChange={setTags}
            onError={setTagErrorMessage}
            openOnLoad
            note="Separate with commas"
            loading={isLoadingTags}
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="button"
            onClick={onClose}
            disabled={isPending}
          >
            Cancel
          </button>
          <LoaderButton
            type="submit"
            hideText="never"
            primary
            isLoading={isPending}
            disabled={!hasChanges || Boolean(tagErrorMessage)}
          >
            Save
          </LoaderButton>
        </div>
      </form>
    </Modal>,
    document.body,
  );
}
