import { type StorageListResponse } from '@/platforms/storage';
import { safelyQuery } from '@/db/query';
import { query } from '@/platforms/postgres';
import { unstable_cache } from 'next/cache';

const createWorkerRegistrationStatusTable = () => query(`
  CREATE TABLE IF NOT EXISTS worker_registration_status (
    url VARCHAR(255) PRIMARY KEY,
    file_name VARCHAR(255),
    uploaded_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(32) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )
`);

const ensureWorkerRegistrationStatusColumns = () => query(`
  ALTER TABLE worker_registration_status
  ADD COLUMN IF NOT EXISTS file_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMP WITH TIME ZONE
`);

const clearStaleWorkerRegistrationStatuses = () => query(`
  DELETE FROM worker_registration_status
  WHERE status='registering'
    AND updated_at < now() - interval '10 minutes'
`);

export const getUnregisteredStorageUploads = async () => {
  return safelyQuery(async () => {
    await createWorkerRegistrationStatusTable();
    await ensureWorkerRegistrationStatusColumns();
    await clearStaleWorkerRegistrationStatuses();
    return query<{
      url: string
      file_name: string | null
      uploaded_at: Date | null
    }>(`
      SELECT url, file_name, uploaded_at
      FROM worker_registration_status
      WHERE status IN ('detected', 'registering')
      ORDER BY
        CASE status WHEN 'registering' THEN 0 ELSE 1 END,
        uploaded_at DESC NULLS LAST,
        created_at DESC
    `).then(({ rows }) => rows.map(row => ({
      url: row.url,
      fileName: row.file_name || row.url.split('/').pop() || row.url,
      uploadedAt: row.uploaded_at ?? undefined,
    } satisfies StorageListResponse[number])));
  }, 'getUnregisteredStorageUploads');
};

export const getUnregisteredStorageUploadsCached = unstable_cache(
  () => getUnregisteredStorageUploads(),
  ['unregistered-storage-uploads'],
  { revalidate: 10 },
);

export const getUnregisteredStorageUploadsCountCached = unstable_cache(
  () => getUnregisteredStorageUploads().then(uploads => uploads.length),
  ['unregistered-storage-uploads-count'],
  { revalidate: 3 },
);

export const getWorkerRegisteringUrls = async () =>
  safelyQuery(async () => {
    await createWorkerRegistrationStatusTable();
    await ensureWorkerRegistrationStatusColumns();
    await clearStaleWorkerRegistrationStatuses();
    return query<{ url: string }>(`
      SELECT url
      FROM worker_registration_status
      WHERE status='registering'
    `).then(({ rows }) => rows.map(row => row.url));
  }, 'getWorkerRegisteringUrls');
