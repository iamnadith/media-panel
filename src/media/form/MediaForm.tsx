/* eslint-disable react-hooks/set-state-in-effect */
'use client';

import {
  ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  FIELDS_WITH_JSON,
  FORM_METADATA_ENTRIES_BY_SECTION,
  FORM_SECTIONS,
  FormFields,
  FormMeta,
  MediaFormData,
  convertFormKeysToLabels,
  getChangedFormFields,
  getFormErrors,
  isFormValid,
} from '.';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import {
  addSubtitleLanguageAction,
  addSubtitlesAction,
  createMediaAction,
  deleteStorageAssetAction,
  deleteSubtitleAction,
  deleteSubtitleLanguageAction,
  getSubtitleLanguagesAction,
  getUniqueVideoLibraryOptionsAction,
  renameSubtitleAction,
  updateMediaAction,
} from '../actions';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx/lite';
import { PATH_ADMIN_PHOTOS, PATH_ADMIN_UPLOADS } from '@/app/path';
import { toastSuccess, toastWarning } from '@/toast';
import { getDimensionsFromSize } from '@/utility/size';
import ImageWithFallback from '@/components/image/ImageWithFallback';
import { Tags, convertTagsForForm } from '@/tag';
import { AiContent } from '../ai/useAiImageQueries';
import AiButton from '../ai/AiButton';
import Spinner from '@/components/Spinner';
import usePreventNavigation from '@/utility/usePreventNavigation';
import { useAppState } from '@/app/AppState';
import UpdateBlurDataButton from '../UpdateBlurDataButton';
import { BLUR_ENABLED, IS_PREVIEW } from '@/app/config';
import ErrorNote from '@/components/ErrorNote';
import { convertRecipesForForm, Recipes } from '@/recipe';
import deepEqual from 'fast-deep-equal/es6/react';
import ApplyRecipeTitleGloballyCheckbox from './ApplyRecipesGloballyCheckbox';
import { convertFilmsForForm, Films } from '@/film';
import { isMakeFujifilm } from '@/platforms/fujifilm';
import MediaFilmIcon from '@/film/MediaFilmIcon';
import FieldsetFavs from './FieldsetFavs';
import { useAppText } from '@/i18n/state/client';
import IconAddUpload from '@/components/icons/IconAddUpload';
import { didVisibilityChange } from '../visibility';
import FieldsetVisibility from '../visibility/FieldsetVisibility';
import MediaColors from '../color/MediaColors';
import { generateColorDataFromString } from '../color/client';
import { capitalize } from '@/utility/string';
import AnchorSections from '@/components/AnchorSections';
import useIsVisible from '@/utility/useIsVisible';
import useHash from '@/utility/useHash';
import { getOptimizedMediaUrlForManipulation } from '../storage';
import {
  getFileNamePartsFromStorageUrl,
  StorageListResponse,
} from '@/platforms/storage';
import SmallDisclosure from '@/components/SmallDisclosure';
import { TbPhoto } from 'react-icons/tb';
import { Albums } from '@/album';
import FieldsetAlbum from '@/album/FieldsetAlbum';
const THUMBNAIL_SIZE = 300;

export default function MediaForm({
  type = 'create',
  initialMediaForm,
  photoStorageUrls,
  updatedExifData,
  updatedBlurData,
  photoAlbumTitles = [],
  albums,
  uniqueTags,
  uniqueStudios = [],
  uniquePerformers = [],
  uniqueRecipes,
  uniqueFilms,
  aiContent,
  shouldStripGpsData,
  onTitleChange,
  onFormDataChange,
  onFormStatusChange,
}: {
  type?: 'create' | 'edit'
  initialMediaForm: Partial<MediaFormData>
  photoStorageUrls?: StorageListResponse
  updatedExifData?: Partial<MediaFormData>
  updatedBlurData?: string
  photoAlbumTitles?: string[]
  albums: Albums
  uniqueTags: Tags
  uniqueStudios?: string[]
  uniquePerformers?: string[]
  uniqueRecipes: Recipes
  uniqueFilms: Films
  aiContent?: AiContent
  shouldStripGpsData?: boolean
  onTitleChange?: (updatedTitle: string) => void
  onFormDataChange?: (formData: Partial<MediaFormData>) => void,
  onFormStatusChange?: (pending: boolean) => void
}) {
  const router = useRouter();
  const [formData, setFormData] =
    useState<Partial<MediaFormData>>(initialMediaForm);
  const [formErrors, setFormErrors] =
    useState(getFormErrors(initialMediaForm));
  const [formActionErrorMessage, setFormActionErrorMessage] = useState('');

  const [albumTitles, setAlbumTitles] = useState(photoAlbumTitles
    .sort((a, b) => a.localeCompare(b))
    .join(','));

  const areAlbumTitlesModified = albumTitles !== photoAlbumTitles
    .sort((a, b) => a.localeCompare(b))
    .join(',');

  const { hash } = useHash();

  const { invalidateSwr, shouldDebugImageFallbacks } = useAppState();

  const appText = useAppText();
  const [studioOptions, setStudioOptions] = useState<string[]>(uniqueStudios);
  const [performerOptions, setPerformerOptions] =
    useState<string[]>(uniquePerformers);

  useEffect(() => {
    if (uniqueStudios.length > 0) {
      setStudioOptions(uniqueStudios);
    }
  }, [uniqueStudios]);

  useEffect(() => {
    if (uniquePerformers.length > 0) {
      setPerformerOptions(uniquePerformers);
    }
  }, [uniquePerformers]);

  useEffect(() => {
    if (
      formData.mediaType !== 'video' ||
      (uniqueStudios.length > 0 && uniquePerformers.length > 0)
    ) {
      return;
    }

    let cancelled = false;
    getUniqueVideoLibraryOptionsAction()
      .then(result => {
        if (cancelled || !result) { return; }
        if (Array.isArray(result.studios) && result.studios.length > 0) {
          setStudioOptions(current =>
            current.length > 0 ? current : result.studios);
        }
        if (Array.isArray(result.performers) && result.performers.length > 0) {
          setPerformerOptions(current =>
            current.length > 0 ? current : result.performers);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [formData.mediaType, uniquePerformers.length, uniqueStudios.length]);

  // Subtitle language options management (must be inside component)
  // No pre-assigned languages; user can add their own
  const defaultSubtitleLangs = useMemo(() => [], []);
  const existingSubtitleLangs = useMemo(() => {
    const langs = new Set<string>();
    (photoStorageUrls || []).forEach(({ url }) => {
      const { fileName } = getFileNamePartsFromStorageUrl(url);
      const match = fileName.match(/-subtitles\.([a-zA-Z0-9_-]+)\.vtt$/i);
      if (match?.[1]) { langs.add(match[1]); }
    });
    return Array.from(langs.values());
  }, [photoStorageUrls]);
  const [subtitleLangOptions, setSubtitleLangOptions] = useState<string[]>(
    Array.from(new Set([...defaultSubtitleLangs, ...existingSubtitleLangs]))
  );
  const [subtitleNewLangInput, setSubtitleNewLangInput] = useState('');
  const [subtitleRenameValues, setSubtitleRenameValues] = useState<Record<string, string>>({});
  const subtitleLangInputRef = useRef<HTMLInputElement>(null);
  const [isSavedLangMenuOpen, setIsSavedLangMenuOpen] = useState(false);
  const savedLangBtnRef = useRef<HTMLButtonElement>(null);
  const [savedLangMenuRect, setSavedLangMenuRect] = useState<{ top: number, left: number } | null>(null);
  // Load saved languages from DB and merge
  useEffect(() => {
    (async () => {
      try {
        const saved = await getSubtitleLanguagesAction();
        if (Array.isArray(saved)) {
          setSubtitleLangOptions(opts => Array.from(new Set([...(opts || []), ...saved])));
        }
      } catch {}
    })();
  }, []);

  const changedFormKeys = useMemo(() =>
    getChangedFormFields(initialMediaForm, formData),
  [initialMediaForm, formData]);
  const formHasChanged = changedFormKeys.length > 0 || areAlbumTitlesModified;
  const onlyChangedFieldIsBlurData =
    changedFormKeys.length === 1 &&
    changedFormKeys[0] === 'blurData';

  usePreventNavigation(formHasChanged && !onlyChangedFieldIsBlurData);

  const canFormBeSubmitted =
    (type === 'create' || formHasChanged) &&
    isFormValid(formData) &&
    !aiContent?.isLoading;

  // Update form when EXIF data
  // is refreshed by parent
  useEffect(() => {
    if (Object.keys(updatedExifData ?? {}).length > 0) {
      const changedKeys: (keyof MediaFormData)[] = [];

      setFormData(currentForm => {
        (Object.entries(updatedExifData ?? {}) as
          [keyof MediaFormData, string][])
          .forEach(([key, value]) => {
            let a = currentForm[key];
            let b = value;
            if (FIELDS_WITH_JSON.includes(key)) {
              try {
                a = a ? JSON.parse(a) : undefined;
                b = b ? JSON.parse(b) : undefined;
              } catch (error) {
                console.log(`Error parsing JSON: ${key}`, error);
              }
            }
            if (!deepEqual(a, b)) {
              changedKeys.push(key as keyof MediaFormData);
            }
          });

        return {
          ...currentForm,
          ...updatedExifData,
        };
      });

      if (changedKeys.length > 0) {
        const fields = convertFormKeysToLabels(changedKeys);
        toastSuccess(`Updated EXIF fields: ${fields.join(', ')}`, 8000);
      } else {
        toastWarning('No new EXIF data found');
      }
    }
  }, [updatedExifData]);

  const url = formData.url ?? '';

  useEffect(() => {
    if (updatedBlurData) {
      setFormData(data => updatedBlurData
        ? { ...data, blurData: updatedBlurData }
        : data);
    } else if (!BLUR_ENABLED) {
      setFormData(data => ({ ...data, blurData: '' }));
    }
  }, [updatedBlurData]);

  useEffect(() =>
    setFormData(data => aiContent?.title
      ? { ...data, title: aiContent?.title }
      : data),
  [aiContent?.title]);

  useEffect(() =>
    setFormData(data => aiContent?.caption
      ? { ...data, caption: aiContent?.caption }
      : data),
  [aiContent?.caption]);

  useEffect(() =>
    setFormData(data => aiContent?.tags
      ? { ...data, tags: aiContent?.tags }
      : data),
  [aiContent?.tags]);

  useEffect(() =>
    setFormData(data => aiContent?.semanticDescription
      ? { ...data, semanticDescription: aiContent?.semanticDescription }
      : data),
  [aiContent?.semanticDescription]);

  useEffect(() => {
    onFormDataChange?.(formData);
  }, [onFormDataChange, formData]);

  const isFieldGeneratingAi = (key: keyof MediaFormData) => {
    switch (key) {
      case 'title':
        return aiContent?.isLoadingTitle;
      case 'caption':
        return aiContent?.isLoadingCaption;
      case 'tags':
        return aiContent?.isLoadingTags;
      case 'semanticDescription':
        return aiContent?.isLoadingSemantic;
      default:
        return false;
    }
  };

  const accessoryForField = (key: keyof MediaFormData) => {
    if (aiContent) {
      switch (key) {
        case 'title':
          return <AiButton
            tabIndex={-1}
            aiContent={aiContent}
            requestFields={['title']}
            shouldConfirm={Boolean(formData.title)}
            className="h-full"
          />;
        case 'caption':
          return <AiButton
            tabIndex={-1}
            aiContent={aiContent}
            requestFields={['caption']}
            shouldConfirm={Boolean(formData.caption)}
            className="h-full"
          />;
        case 'tags':
          return <AiButton
            tabIndex={-1}
            aiContent={aiContent}
            requestFields={['tags']}
            shouldConfirm={Boolean(formData.tags)}
            className="h-full"
          />;
        case 'semanticDescription':
          return <AiButton
            tabIndex={-1}
            aiContent={aiContent}
            requestFields={['semantic']}
            shouldConfirm={Boolean(formData.semanticDescription)}
          />;
        case 'blurData':
          return shouldDebugImageFallbacks && type === 'edit' && formData.url
            ? <UpdateBlurDataButton
              photoUrl={getOptimizedMediaUrlForManipulation(
                formData.url,
                IS_PREVIEW,
              )}
              onUpdatedBlurData={blurData =>
                setFormData(data => ({ ...data, blurData }))}
            />
            : null;
      }
    }
  };

  const footerForField = (key: keyof MediaFormData) => {
    switch (key) {
      case 'url':
        return photoStorageUrls
          ? <SmallDisclosure label="Optimized file set">
            <div className="space-y-1">
              {photoStorageUrls
                // Hide internal manifest JSON from the list
                .filter(({ url }) => !getFileNamePartsFromStorageUrl(url).fileName.endsWith('-subtitles.json'))
                .map(({ url, size }) => {
                  const { fileName } = getFileNamePartsFromStorageUrl(url);
                  const mainFileName = getFileNamePartsFromStorageUrl(String((initialMediaForm as any).url || '')).fileName;
                  const canDelete = Boolean(mainFileName && mainFileName !== fileName);
                  return (
                    <div key={url} className="flex items-start w-full gap-3 py-1">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <TbPhoto className="text-medium shrink-0" />
                        <Link
                          href={url}
                          target="_blank"
                          className="hover:underline break-all whitespace-normal min-w-0 flex-1"
                        >
                          {fileName}
                        </Link>
                      </div>
                      <span className="w-16 text-right text-dim shrink-0 self-start">{size}</span>
                      {canDelete && (
                        <div className="shrink-0 self-start">
                          <button
                            type="button"
                            className="text-error underline decoration-dotted"
                            onClick={() => {
                              if (!confirm('Delete this file from storage?')) { return; }
                              const fd = new FormData();
                              fd.set('photoId', String((initialMediaForm as any).id));
                              fd.set('assetFileName', fileName);
                              deleteStorageAssetAction(fd).then(() => router.refresh());
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </SmallDisclosure>
          : undefined;
      case 'caption':
        // Add a subtitles management panel when editing
        return type === 'edit' &&
          photoStorageUrls &&
          formData.mediaType === 'video'
          ? <SmallDisclosure label="Subtitles">
            <div className="space-y-2">
              <div className="text-sm text-dim">Existing tracks</div>
              <div className="space-y-1">
                {photoStorageUrls
                  .filter(({ url }) => /-subtitles(\.[a-zA-Z0-9_-]+)?\.vtt$/i.test(getFileNamePartsFromStorageUrl(url).fileName))
                  .map(({ url }) => {
                    const { fileName } = getFileNamePartsFromStorageUrl(url);
                    const match = fileName.match(/-subtitles\.([a-zA-Z0-9_-]+)\.vtt$/i);
                    const lang = match?.[1] || 'default';
                    return (
                      <div key={url} className="flex items-start w-full justify-between gap-3 py-1">
                        <Link href={url} target="_blank" className="underline break-all whitespace-normal min-w-0 flex-1">
                          {fileName}
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="text"
                            list="subtitle-lang-options"
                            className="px-1.5 py-0.5 rounded border border-gray-300 dark:border-gray-700 bg-transparent text-sm w-[100px]"
                            value={subtitleRenameValues[fileName] ?? lang}
                            onChange={(e) => setSubtitleRenameValues(v => ({ ...v, [fileName]: e.target.value }))}
                            placeholder="lang"
                          />
                          <button
                            type="button"
                            className="underline decoration-dotted text-sm"
                            onClick={() => {
                              const next = (subtitleRenameValues[fileName] ?? lang).trim();
                              if (!next || next === lang) { return; }
                              if (!/^[a-zA-Z0-9_-]{1,16}$/.test(next)) { alert('Invalid language code.'); return; }
                              if (!confirm(`Change language to '${next}'?`)) { return; }
                              const fd = new FormData();
                              fd.set('photoId', String((initialMediaForm as any).id));
                              fd.set('subtitleFileName', fileName);
                              fd.set('subtitleNewLang', next);
                              renameSubtitleAction(fd).then(() => {
                                if (!subtitleLangOptions.includes(next)) {
                                  setSubtitleLangOptions(opts => Array.from(new Set([...opts, next])));
                                }
                                setSubtitleRenameValues(v => ({ ...v, [fileName]: next }));
                                router.refresh();
                              });
                            }}
                          >Save</button>
                          <button
                            type="button"
                            className="text-error underline decoration-dotted"
                            onClick={() => {
                              if (!confirm('Delete this subtitle from storage?')) { return; }
                              const fd = new FormData();
                              fd.set('photoId', String((initialMediaForm as any).id));
                              fd.set('subtitleFileName', fileName);
                              deleteSubtitleAction(fd).then(() => router.refresh());
                            }}
                          >Delete</button>
                        </div>
                      </div>
                    );
                  })}
              </div>
              <div className="h-px bg-gray-200 dark:bg-gray-700 my-2" />
              <div className="text-sm text-dim">Add subtitles (SRT, ASS/SSA, VTT, IDX+SUB)</div>
              <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-end relative">
                <input type="hidden" name="photoId" value={String((initialMediaForm as any).id)} />
                <input type="file" name="subtitleFiles" multiple accept=".vtt,.srt,.ass,.ssa,.idx,.sub" className="block" required />
                <input ref={subtitleLangInputRef} type="text" name="subtitleLang" list="subtitle-lang-options" placeholder="language (e.g., en)" className="px-2 py-1 rounded border border-gray-300 dark:border-gray-700 bg-transparent" required />
                <button
                  type="button"
                  ref={savedLangBtnRef}
                  className="underline decoration-dotted"
                  onClick={() => {
                    setIsSavedLangMenuOpen(v => !v);
                    try {
                      const r = savedLangBtnRef.current?.getBoundingClientRect();
                      if (r) { setSavedLangMenuRect({ top: r.bottom + 4, left: r.left }); }
                    } catch {}
                  }}
                >Saved</button>
                <button type="submit" className="underline decoration-dotted" formAction={addSubtitlesAction} formEncType="multipart/form-data">Upload</button>
                {isSavedLangMenuOpen && savedLangMenuRect && typeof document !== 'undefined' && createPortal(
                  <div
                    className="z-[2000] rounded bg-main shadow-md p-2 text-sm w-[220px] max-h-72 overflow-auto border border-gray-200/0 dark:border-gray-700/0"
                    style={{ position: 'fixed', top: savedLangMenuRect.top, left: savedLangMenuRect.left }}
                  >
                    {/* Add new language inline */}
                    <div className="flex items-end gap-2 pb-2 mb-2 border-b border-gray-200 dark:border-gray-700">
                      <input
                        type="text"
                        value={subtitleNewLangInput}
                        onChange={(e) => setSubtitleNewLangInput(e.target.value)}
                        placeholder="add (e.g., en)"
                        className="px-2 py-1 rounded border border-gray-300 dark:border-gray-700 bg-transparent flex-1"
                      />
                      <button
                        type="button"
                        className="underline decoration-dotted"
                        onClick={() => {
                          const next = subtitleNewLangInput.trim();
                          if (!next) { return; }
                          if (!/^[a-zA-Z0-9_-]{1,16}$/.test(next)) { alert('Invalid language code.'); return; }
                          addSubtitleLanguageAction(next).then(() => {
                            setSubtitleLangOptions(opts => Array.from(new Set([...(opts || []), next])));
                            if (subtitleLangInputRef.current) { subtitleLangInputRef.current.value = next; }
                            setSubtitleNewLangInput('');
                            setIsSavedLangMenuOpen(false);
                          });
                        }}
                      >Add</button>
                    </div>
                    {/* Saved list with pick/remove */}
                    {subtitleLangOptions.length === 0 &&
                      <div className="px-1.5 py-1 text-dim">No saved languages</div>}
                    {subtitleLangOptions.map(code => (
                      <div key={code} className="flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800">
                        <button
                          type="button"
                          className="text-left grow"
                          onClick={() => {
                            if (subtitleLangInputRef.current) {
                              subtitleLangInputRef.current.value = code;
                            }
                            setIsSavedLangMenuOpen(false);
                          }}
                        >{code}</button>
                        <button
                          type="button"
                          className="text-error underline decoration-dotted"
                          onClick={() => {
                            if (!confirm(`Remove '${code}' from list?`)) { return; }
                            deleteSubtitleLanguageAction(code).then(() => {
                              setSubtitleLangOptions(opts => opts.filter(v => v !== code));
                            });
                          }}
                        >Remove</button>
                      </div>
                    ))}
                  </div>,
                  document.body,
                )}
              </div>
              <datalist id="subtitle-lang-options">
                {subtitleLangOptions.map(opt => <option key={opt} value={opt} />)}
              </datalist>
            </div>
          </SmallDisclosure>
          : undefined;
    }
  };

  const isFieldHidden = (
    key: FormFields,
    hideIfEmpty?: boolean,
    shouldHide?: FormMeta['shouldHide'],
  ) => {
    if (
      key === 'blurData' &&
      type === 'create' &&
      !BLUR_ENABLED &&
      !shouldDebugImageFallbacks
    ) {
      return true;
    } else {
      return (
        (hideIfEmpty && !formData[key]) ||
        shouldHide?.(formData, changedFormKeys)
      );
    }
  };

  const onMatchResults = useCallback((didFindMatchingMedia: boolean) => {
    setFormData(data => ({
      ...data,
      applyRecipeTitleGlobally: didFindMatchingMedia
        ? 'true'
        : 'false',
    }));
  }, [setFormData]);

  const studioTagOptions = useMemo(() =>
    studioOptions.map(studio => ({ value: studio })),
  [studioOptions]);

  const performerTagOptions = useMemo(() =>
    performerOptions.map(performer => ({ value: performer })),
  [performerOptions]);

  const formContent = useMemo(() =>
    FORM_METADATA_ENTRIES_BY_SECTION(
      convertTagsForForm(uniqueTags, appText),
      studioTagOptions,
      performerTagOptions,
      convertRecipesForForm(uniqueRecipes),
      convertFilmsForForm(uniqueFilms, isMakeFujifilm(formData.make)),
      aiContent !== undefined,
      shouldStripGpsData,
    ), [
    uniqueTags,
    studioTagOptions,
    performerTagOptions,
    appText,
    uniqueRecipes,
    uniqueFilms,
    formData.make,
    aiContent,
    shouldStripGpsData,
  ]);

  const ref = useRef<HTMLImageElement>(null);
  const isThumbnailVisible = useIsVisible({ ref, initiallyVisible: true });
  const thumbnailDimensions =
    getDimensionsFromSize(THUMBNAIL_SIZE, formData.aspectRatio);
  const thumbnail = (includeRef?: boolean, className?: string) => {
    const isVideo = (formData.mediaType || (initialMediaForm as any).mediaType) === 'video';
    if (isVideo) {
      const preview = (photoStorageUrls || []).find(({ url }) => /-preview\.(mp4|webm)$/i.test(getFileNamePartsFromStorageUrl(url).fileName))?.url || (initialMediaForm as any).previewUrl || url;
      const poster = (photoStorageUrls || []).find(({ url }) => /-poster\.jpg$/i.test(getFileNamePartsFromStorageUrl(url).fileName))?.url || (initialMediaForm as any).posterUrl;
      return (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video
          ref={includeRef ? (ref as any) : undefined}
          src={preview}
          poster={poster}
          className={clsx(
            'border rounded-md overflow-hidden',
            'border-gray-200 dark:border-gray-700',
            'bg-black object-contain',
            className,
          )}
          style={{ width: thumbnailDimensions.width, height: thumbnailDimensions.height }}
          muted
          loop
          playsInline
          autoPlay
          controlsList="nodownload noplaybackrate"
          onContextMenu={(e) => e.preventDefault()}
          preload="auto"
        />
      );
    }
    return (
      <ImageWithFallback
        ref={includeRef ? ref : undefined}
        alt="Upload"
        src={url}
        className={clsx(
          'border rounded-md overflow-hidden',
          'border-gray-200 dark:border-gray-700',
          className,
        )}
        blurDataURL={formData.blurData}
        blurCompatibilityLevel="none"
        width={thumbnailDimensions.width}
        height={thumbnailDimensions.height}
        priority
      />
    );
  };

  return (
    <div className="space-y-4 max-w-[38rem] relative">
      <div className="flex gap-2">
        <div className="relative">
          {thumbnail(true)}
          <div className={clsx(
            'max-md:hidden',
            'fixed top-8',
            // Orient around responsive form fields
            'left-[77%] min-[850px]:left-[41rem] lg:left-[42rem]',
            'mr-4',
            // Prevent image blocking form button interaction
            'pointer-events-none',
          )}>
            {thumbnail(false, clsx(
              'opacity-0 -translate-y-4',
              !isThumbnailVisible &&
                'opacity-100 translate-y-0 transition-all duration-300',
            ))}
          </div>
          <div className={clsx(
            'absolute top-2 left-2 transition-opacity duration-500',
            aiContent?.isLoading ? 'opacity-100' : 'opacity-0',
          )}>
            <div className={clsx(
              'leading-none text-xs font-medium uppercase tracking-wide',
              'px-1.5 py-1 rounded-[4px]',
              'inline-flex items-center gap-2',
              'bg-white/70 dark:bg-black/60 backdrop-blur-md',
              'border border-gray-900/10 dark:border-gray-700/70',
              'select-none',
            )}>
              <Spinner
                color="text"
                size={9}
                className={clsx(
                  'text-extra-dim',
                  'translate-x-[1px] translate-y-[0.5px]',
                )}
              />
              Analyzing image
            </div>
          </div>
        </div>
      </div>
      {formActionErrorMessage &&
        <ErrorNote>{formActionErrorMessage}</ErrorNote>}
      <div className={clsx(
        'flex gap-4',
        'sticky top-0 z-10 bg-main',
        'border-b border-gray-200 dark:border-gray-700',
        'uppercase tracking-wide text-sm',
        '*:py-2',
      )}>
        <span className="flex gap-4 max-sm:hidden">
          <span>Media Details</span>
          <span className="text-extra-extra-dim">/</span>
        </span>
        {FORM_SECTIONS.map(section => (
          <a
            key={section}
            href={`#${section}`}
            className={clsx(
              'cursor-pointer hover:text-main',
              'active:border-b-2',
              'active:border-b-gray-200 dark:active:border-b-gray-700',
              section === hash
                ? 'font-bold border-b-2 border-b-black dark:border-b-white'
                : 'text-dim',
            )}
          >
            {capitalize(section)}
          </a>
        ))}
      </div>
      <form
        action={data => (type === 'create'
          ? createMediaAction
          : updateMediaAction
        )(data)
          .catch(e => {
            if (e.message !== 'NEXT_REDIRECT') {
              setFormActionErrorMessage(e.message);
            }
          })}
        onSubmit={() => {
          setFormActionErrorMessage('');
          (document.activeElement as HTMLElement)?.blur?.();
          invalidateSwr?.();
        }}
      >
        <input
          type="hidden"
          name="uploadOriginalFileName"
          value={formData.uploadOriginalFileName ?? ''}
        />
        {/* Fields */}
        <AnchorSections
          className="mt-6 space-y-5 *:space-y-5"
          classNameSection="scroll-mt-12"
          sections={formContent
            .map(({ section, fields }) => ({
              id: section,
              content: <>
                {fields.map(([key, {
                  label,
                  note,
                  noteShort,
                  required,
                  selectOptions,
                  selectOptionsDefaultLabel,
                  tagOptions,
                  tagOptionsLimit,
                  tagOptionsLimitValidationMessage,
                  tagOptionsShouldParameterize,
                  readOnly,
                  hideModificationStatus,
                  validate,
                  validateStringMaxLength,
                  spellCheck,
                  capitalize,
                  hideIfEmpty,
                  shouldHide,
                  loadingMessage,
                  type,
                  staticValue,
                }]) => {
                  if (!isFieldHidden(key, hideIfEmpty, shouldHide)) {
                    // eslint-disable-next-line max-len
                    const fieldProps: ComponentProps<typeof FieldsetWithStatus> = {
                      id: key,
                      label: label + (
                        key === 'blurData' && shouldDebugImageFallbacks
                          ? ` (${(formData[key] ?? '').length} chars.)`
                          : ''
                      ),
                      note,
                      noteShort,
                      error: formErrors[key],
                      value: staticValue ?? formData[key] ?? '',
                      isModified: (
                        !hideModificationStatus &&
                        changedFormKeys.includes(key)
                      ),
                      onChange: value => {
                        const formUpdated = { ...formData, [key]: value };
                        setFormData(formUpdated);
                        if (validate) {
                          setFormErrors({
                            ...formErrors, [key]:
                            validate(value),
                          });
                        } else if (validateStringMaxLength !== undefined) {
                          setFormErrors({
                            ...formErrors,
                            [key]: value.length > validateStringMaxLength
                              ? `${validateStringMaxLength} characters or less`
                              : undefined,
                          });
                        }
                        if (key === 'title') {
                          onTitleChange?.(value.trim());
                        }
                      },
                      selectOptions,
                      selectOptionsDefaultLabel: selectOptionsDefaultLabel,
                      tagOptions,
                      tagOptionsLimit,
                      tagOptionsLimitValidationMessage,
                      tagOptionsShouldParameterize,
                      required,
                      readOnly,
                      spellCheck,
                      capitalize,
                      placeholder: loadingMessage && !formData[key]
                        ? loadingMessage
                        : undefined,
                      loading: (
                        (loadingMessage && !formData[key] ? true : false) ||
                        isFieldGeneratingAi(key)
                      ),
                      type,
                      accessory: accessoryForField(key),
                      footer: footerForField(key),
                    };
                    switch (key) {
                      case 'film':
                        return <FieldsetWithStatus
                          key={key}
                          {...fieldProps}
                          tagOptionsDefaultIcon={<span
                            className="w-4 overflow-hidden"
                          >
                            <MediaFilmIcon />
                          </span>}
                        />;
                      case 'applyRecipeTitleGlobally':
                        return <ApplyRecipeTitleGloballyCheckbox
                          key={key}
                          {...fieldProps}
                          photoId={initialMediaForm.id}
                          recipeTitle={formData.recipeTitle}
                          hasRecipeTitleChanged={
                            changedFormKeys.includes('recipeTitle')}
                          recipeData={formData.recipeData}
                          film={formData.film}
                          onMatchResults={onMatchResults}
                        />;
                      case 'colorData':
                        return <FieldsetWithStatus
                          key={key}
                          {...fieldProps}
                          noteComplex={<MediaColors
                            classNameDot="size-[13px]!"
                            // eslint-disable-next-line max-len
                            colorData={generateColorDataFromString(formData.colorData)}
                          />}
                        />;
                      case 'tags':
                        return <FieldsetWithStatus
                          key={key}
                          {...fieldProps}
                          className="relative z-2"
                        />;
                      case 'albums':
                        return <FieldsetAlbum
                          key={key}
                          {...fieldProps}
                          albumOptions={albums}
                          value={albumTitles}
                          onChange={value => setAlbumTitles(value)}
                          isModified={areAlbumTitlesModified}
                          className={clsx(
                            fieldProps.className,
                            'relative z-1',
                          )}
                        />;
                      case 'visibility':
                        return <FieldsetVisibility
                          key={key}
                          {...fieldProps}
                          formData={formData}
                          setFormData={setFormData}
                          isModified={didVisibilityChange(
                            initialMediaForm,
                            formData,
                          )}
                        />;
                      case 'favorite':
                        return <FieldsetFavs
                          key={key}
                          {...fieldProps}
                        />;
                      default:
                        return <FieldsetWithStatus
                          key={key}
                          {...fieldProps}
                        />;
                    }
                  }
                })}
              </>,
            }))}
        />
        {/* Actions */}
        <div className={clsx(
          'flex gap-3 sticky bottom-0',
          'pb-4 md:pb-8 mt-16',
          'relative z-10',
        )}>
          <Link
            className="button"
            href={type === 'edit' ? PATH_ADMIN_PHOTOS : PATH_ADMIN_UPLOADS}
          >
            Cancel
          </Link>
          <SubmitButtonWithStatus
            icon={type === 'create' && <IconAddUpload />}
            disabled={!canFormBeSubmitted}
            onFormStatusChange={onFormStatusChange}
            hideText="never"
            primary
          >
            {type === 'create' ? 'Add' : 'Update'}
          </SubmitButtonWithStatus>
          <div className={clsx(
            'absolute -top-16 -left-2 right-0 bottom-0 -z-10',
            'pointer-events-none',
            'bg-linear-to-t',
            'from-white/90 from-60%',
            'dark:from-black/90 dark:from-50%',
          )} />
        </div>
      </form>
    </div>
  );
};
