import 'server-only';

import { query } from '@/platforms/postgres';
import { ACTIVE_SUPERADMIN_EXISTS_SQL, hasActiveSuperAdmin } from './users';
import { getRequestSetupState } from './request-page-access';
import {
  SITE_ACCESS_SETTINGS_DEFAULTS,
  SITE_ACCESS_SETTINGS_SECURE_FALLBACK,
  type SiteAccessSettings,
  parseSiteAccessSettings,
} from './site-access-schema';

const SETTINGS_CACHE_MS = 5_000;
type CachedSiteAccessSettings = {
  settings: SiteAccessSettings
  expiresAt: number
};
type PageAccess = {
  hasActiveSuperAdmin: boolean
  siteAccess: SiteAccessSettings
};
type SettingsValues = Partial<Record<keyof SiteAccessSettings, string>>;
let settingsCache: CachedSiteAccessSettings | undefined;
let settingsRequest: Promise<SiteAccessSettings> | undefined;
let pageAccessRequest: Promise<PageAccess> | undefined;

const cacheSiteAccessSettings = (
  settings: SiteAccessSettings,
  previousCache: CachedSiteAccessSettings | undefined,
) => {
  // A settings form save may finish while an older read is in flight.
  if (settingsCache && settingsCache !== previousCache) { return settingsCache.settings; }
  settingsCache = { settings, expiresAt: Date.now() + SETTINGS_CACHE_MS };
  return settings;
};

const ensureSiteAccessSettingsTable = () => query(`
  CREATE TABLE IF NOT EXISTS site_access_configuration (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )
`);

const loadSiteAccessSettings = async () => {
  const read = () => query<{ key: string, value: string }>(`
    SELECT key, value FROM site_access_configuration
  `);
  const { rows } = await read().catch(async error => {
    if (error?.code !== '42P01') { throw error; }
    await ensureSiteAccessSettingsTable();
    return read();
  });
  return parseSiteAccessSettings(Object.fromEntries(
    rows.map(({ key, value }) => [key, value]),
  ) as SettingsValues);
};

export const getSiteAccessSettings = async () => {
  if (settingsCache && settingsCache.expiresAt > Date.now()) {
    return settingsCache.settings;
  }
  if (!settingsRequest) {
    const previousCache = settingsCache;
    settingsRequest = loadSiteAccessSettings()
      .then(settings => cacheSiteAccessSettings(settings, previousCache))
      .finally(() => { settingsRequest = undefined; });
  }
  return settingsRequest;
};

export const saveSiteAccessSettings = async (
  settings: SiteAccessSettings,
) => {
  await ensureSiteAccessSettingsTable();
  await query(`
    INSERT INTO site_access_configuration (key, value, updated_at)
    VALUES
      ('siteVisibility', $1, now()),
      ('newRegistrationsEnabled', $2, now()),
      ('loginVerificationRequired', $3, now())
    ON CONFLICT (key) DO UPDATE SET
      value=EXCLUDED.value,
      updated_at=now()
  `, [
    settings.siteVisibility,
    String(settings.newRegistrationsEnabled),
    String(settings.loginVerificationRequired),
  ]);
  settingsCache = {
    settings,
    expiresAt: Date.now() + SETTINGS_CACHE_MS,
  };
};

export const getSiteAccessSettingsSafe = () => getSiteAccessSettings()
  .catch(() => ({ ...SITE_ACCESS_SETTINGS_DEFAULTS }));

export const getSiteAccessSettingsForAuthorization = () =>
  getSiteAccessSettings()
    .catch(() => ({ ...SITE_ACCESS_SETTINGS_SECURE_FALLBACK }));

const readPageAccessSeparately = async (): Promise<PageAccess> => {
  const installed = await hasActiveSuperAdmin();
  return {
    hasActiveSuperAdmin: installed,
    siteAccess: installed
      ? await getSiteAccessSettingsForAuthorization()
      : { ...SITE_ACCESS_SETTINGS_SECURE_FALLBACK },
  };
};

const loadPageAccess = (): Promise<PageAccess> => {
  if ((settingsCache && settingsCache.expiresAt > Date.now()) || settingsRequest) {
    return readPageAccessSeparately();
  }

  const previousCache = settingsCache;
  return query<{ installed: boolean; settings: SettingsValues | null }>(`
    SELECT ${ACTIVE_SUPERADMIN_EXISTS_SQL} AS installed,
      (SELECT jsonb_object_agg(key, value) FROM site_access_configuration) AS settings
  `).then(({ rows: [row] }) => ({
    hasActiveSuperAdmin: row.installed,
    siteAccess: row.installed
      ? cacheSiteAccessSettings(parseSiteAccessSettings(row.settings ?? {}), previousCache)
      : { ...SITE_ACCESS_SETTINGS_SECURE_FALLBACK },
  }))
    // Keep the existing schema bootstrap and secure defaults if the combined
    // read cannot run, including when either table is absent during setup.
    .catch(readPageAccessSeparately);
};

export const getPageAccessForAuthorization = async (): Promise<PageAccess> => {
  const installed = getRequestSetupState();
  if (installed !== undefined) {
    return {
      hasActiveSuperAdmin: installed,
      siteAccess: installed
        ? await getSiteAccessSettingsForAuthorization()
        : { ...SITE_ACCESS_SETTINGS_SECURE_FALLBACK },
    };
  }
  // Share concurrent reads, but check for an active admin again after each
  // batch even when the site policy itself is still cached.
  return pageAccessRequest ??= loadPageAccess().finally(() => { pageAccessRequest = undefined; });
};
