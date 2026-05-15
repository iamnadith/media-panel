import { safelyQuery } from '@/db/query';
import { query } from '@/platforms/postgres';

export const createUploadRegistrationHintsTable = () => query(`
  CREATE TABLE IF NOT EXISTS upload_registration_hints (
    url VARCHAR(255) PRIMARY KEY,
    original_file_name VARCHAR(255),
    title VARCHAR(255),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )
`);

export const upsertUploadRegistrationHint = async ({
  url,
  originalFileName,
  title,
}: {
  url: string
  originalFileName?: string
  title?: string
}) =>
  safelyQuery(async () => {
    await createUploadRegistrationHintsTable();
    await query(`
      INSERT INTO upload_registration_hints (url, original_file_name, title)
      VALUES ($1, $2, $3)
      ON CONFLICT (url) DO UPDATE SET
        original_file_name=
          COALESCE(EXCLUDED.original_file_name, upload_registration_hints.original_file_name),
        title=COALESCE(EXCLUDED.title, upload_registration_hints.title),
        updated_at=now()
    `, [url, originalFileName ?? null, title ?? null]);
  }, 'upsertUploadRegistrationHint');
