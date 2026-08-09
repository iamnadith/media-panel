import crypto from 'crypto';
import { query } from '@/platforms/postgres';
import { hashPassword, passwordMatches } from './password';

export { hashPassword, passwordMatches } from './password';

export type UserRole = 'superadmin' | 'admin' | 'user';
export type UserStatus = 'active' | 'disabled';
export type VideoPreviewMode = 'off' | 'smart' | 'all';

export type AppUser = {
  id: string
  name: string
  email: string
  username?: string
  role: UserRole
  status: UserStatus
  emailVerified: boolean
  googleLinked: boolean
  hasPassword: boolean
  googleSub?: string
  profileImageUrl?: string
  mobileNumber?: string
  mobileVerified: boolean
  twoFactorEnabled: boolean
  totpEnabled: boolean
  totpSecret?: string
  totpLastUsedCounter?: number
  loginVerificationNonce?: string
  wideGridEnabled?: boolean
  videoPreviewMode?: VideoPreviewMode
  createdAt: Date
  updatedAt: Date
};

type UserRow = {
  id: string
  name: string
  email: string
  username: string | null
  password_hash: string | null
  has_password?: boolean
  role: UserRole
  status: UserStatus
  email_verified: boolean
  google_linked: boolean
  google_sub: string | null
  profile_image_url: string | null
  mobile_number: string | null
  mobile_verified: boolean
  two_factor_enabled: boolean
  totp_enabled: boolean
  totp_secret: string | null
  totp_last_used_counter: number | null
  login_verification_nonce: string | null
  wide_grid_enabled: boolean | null
  video_preview_mode: VideoPreviewMode | null
  created_at: Date
  updated_at: Date
};

type VerificationPurpose = 'signup' | 'login' | 'password-reset';
type SmsVerificationPurpose = 'mobile-setup' | 'login' | 'password-reset';

const AUTH_USERS_TABLE = 'auth_users';
export const AUTH_USERS_CACHE_TAG = 'auth-users';
const AUTH_CODES_TABLE = 'auth_verification_codes';
const AUTH_SMS_CODES_TABLE = 'auth_sms_verification_codes';
const CODE_TTL_MINUTES = 10;

let authTablesReady: Promise<void> | undefined;

export const ensureAuthTables = async () => {
  authTablesReady ??= query(`
    CREATE TABLE IF NOT EXISTS ${AUTH_USERS_TABLE} (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      username TEXT UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      google_linked BOOLEAN NOT NULL DEFAULT FALSE,
      google_sub TEXT UNIQUE,
      profile_image_url TEXT,
      mobile_number TEXT,
      mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
      two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      totp_secret TEXT,
      totp_last_used_counter INTEGER,
      login_verification_nonce TEXT,
      wide_grid_enabled BOOLEAN,
      video_preview_mode TEXT NOT NULL DEFAULT 'smart',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    ALTER TABLE ${AUTH_USERS_TABLE}
      ADD COLUMN IF NOT EXISTS profile_image_url TEXT,
      ADD COLUMN IF NOT EXISTS mobile_number TEXT,
      ADD COLUMN IF NOT EXISTS mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS totp_secret TEXT,
      ADD COLUMN IF NOT EXISTS totp_last_used_counter INTEGER,
      ADD COLUMN IF NOT EXISTS login_verification_nonce TEXT,
      ADD COLUMN IF NOT EXISTS wide_grid_enabled BOOLEAN,
      ADD COLUMN IF NOT EXISTS video_preview_mode TEXT NOT NULL DEFAULT 'smart';

    CREATE TABLE IF NOT EXISTS ${AUTH_CODES_TABLE} (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES ${AUTH_USERS_TABLE}(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS ${AUTH_SMS_CODES_TABLE} (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES ${AUTH_USERS_TABLE}(id) ON DELETE CASCADE,
      mobile_number TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `).then(() => undefined);
  return authTablesReady;
};

const mapUser = (row: UserRow): AppUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  username: row.username ?? undefined,
  role: row.role,
  status: row.status,
  emailVerified: row.email_verified,
  googleLinked: row.google_linked,
  hasPassword: row.has_password ?? Boolean(row.password_hash),
  googleSub: row.google_sub ?? undefined,
  profileImageUrl: row.profile_image_url ?? undefined,
  mobileNumber: row.mobile_number ?? undefined,
  mobileVerified: row.mobile_verified,
  twoFactorEnabled: row.two_factor_enabled,
  totpEnabled: row.totp_enabled,
  totpSecret: row.totp_secret ?? undefined,
  totpLastUsedCounter: row.totp_last_used_counter ?? undefined,
  loginVerificationNonce: row.login_verification_nonce ?? undefined,
  wideGridEnabled: row.wide_grid_enabled ?? undefined,
  videoPreviewMode: row.video_preview_mode ?? 'smart',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const isUsername = (value: string) =>
  /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{2,29}$/.test(value);

export const isStrongPassword = (value: string) =>
  value.length >= 8 && /[A-Z]/.test(value) && /[a-z]/.test(value) && /\d/.test(value);

const hashCode = (
  userId: string,
  email: string,
  purpose: VerificationPurpose,
  code: string,
) => crypto
  .createHash('sha256')
  .update(`${userId}:${normalizeEmail(email)}:${purpose}:${code}`)
  .digest('hex');

const hashSmsCode = (
  userId: string,
  mobileNumber: string,
  purpose: SmsVerificationPurpose,
  code: string,
) => crypto
  .createHash('sha256')
  .update(`${userId}:${mobileNumber}:${purpose}:${code}`)
  .digest('hex');

const generateCode = () =>
  String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

const publicFields = `
  id, name, email, username, role, status, email_verified, google_linked,
  google_sub, profile_image_url, mobile_number, mobile_verified,
  two_factor_enabled, totp_enabled, totp_secret, totp_last_used_counter,
  login_verification_nonce, (password_hash IS NOT NULL) AS has_password,
  wide_grid_enabled, video_preview_mode,
  created_at, updated_at
`;

export const getAllUsers = async () => {
  await ensureAuthTables();
  const { rows } = await query<UserRow>(`
    SELECT ${publicFields}
    FROM ${AUTH_USERS_TABLE}
    ORDER BY created_at ASC
  `);
  return rows.map(mapUser);
};

export const getUsersCount = async () => {
  await ensureAuthTables();
  const { rows } = await query<{ count: string | number }>(`
    SELECT COUNT(*) AS count FROM ${AUTH_USERS_TABLE}
  `);
  return Number(rows[0]?.count ?? 0);
};

export const getUsersPage = async (limit = 20, offset = 0) => {
  await ensureAuthTables();
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const safeOffset = Math.max(Math.trunc(offset), 0);
  const [{ rows }, total] = await Promise.all([
    query<UserRow>(`
      SELECT ${publicFields}
      FROM ${AUTH_USERS_TABLE}
      ORDER BY created_at ASC
      LIMIT $1 OFFSET $2
    `, [safeLimit, safeOffset]),
    getUsersCount(),
  ]);
  return { users: rows.map(mapUser), total };
};

export const findUserByEmail = async (email: string) => {
  await ensureAuthTables();
  const { rows } = await query<UserRow>(`
    SELECT * FROM ${AUTH_USERS_TABLE} WHERE email=$1 LIMIT 1
  `, [normalizeEmail(email)]);
  return rows[0];
};

export const findUserById = async (id: string) => {
  await ensureAuthTables();
  const { rows } = await query<UserRow>(`
    SELECT * FROM ${AUTH_USERS_TABLE} WHERE id=$1 LIMIT 1
  `, [id]);
  return rows[0] ? mapUser(rows[0]) : undefined;
};

export const findUserByIdentifier = async (identifier: string) => {
  await ensureAuthTables();
  const value = identifier.trim();
  const { rows } = await query<UserRow>(`
    SELECT * FROM ${AUTH_USERS_TABLE}
    WHERE email=$1 OR username=$2
    LIMIT 1
  `, [normalizeEmail(value), value]);
  return rows[0];
};

export const findUserByGoogleSub = async (googleSub: string) => {
  await ensureAuthTables();
  const { rows } = await query<UserRow>(`
    SELECT * FROM ${AUTH_USERS_TABLE} WHERE google_sub=$1 LIMIT 1
  `, [googleSub]);
  return rows[0] ? mapUser(rows[0]) : undefined;
};

export const createUser = async ({
  name,
  email,
  username,
  password,
  role = 'user',
  status = 'active',
  emailVerified = false,
  googleLinked = false,
  googleSub,
  profileImageUrl,
  mobileNumber,
  mobileVerified = false,
  twoFactorEnabled = false,
}: {
  name: string
  email: string
  username?: string
  password?: string
  role?: UserRole
  status?: UserStatus
  emailVerified?: boolean
  googleLinked?: boolean
  googleSub?: string
  profileImageUrl?: string
  mobileNumber?: string
  mobileVerified?: boolean
  twoFactorEnabled?: boolean
}) => {
  await ensureAuthTables();
  const { rows } = await query<UserRow>(`
    INSERT INTO ${AUTH_USERS_TABLE} (
      id, name, email, username, password_hash, role, status,
      email_verified, google_linked, google_sub, profile_image_url,
      mobile_number, mobile_verified, two_factor_enabled
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
    )
    RETURNING ${publicFields}
  `, [
    crypto.randomUUID(),
    name.trim(),
    normalizeEmail(email),
    username?.trim() || null,
    password ? hashPassword(password) : null,
    role,
    status,
    emailVerified,
    googleLinked,
    googleSub ?? null,
    profileImageUrl ?? null,
    mobileNumber?.trim() || null,
    mobileVerified,
    twoFactorEnabled,
  ]);
  return mapUser(rows[0]);
};

export const upsertGoogleUser = async ({
  googleSub,
  email,
  name,
  profileImageUrl,
}: {
  googleSub: string
  email: string
  name: string
  profileImageUrl?: string
}) => {
  await ensureAuthTables();
  const existingByGoogle = await findUserByGoogleSub(googleSub);
  if (existingByGoogle) {
    const { rows } = await query<UserRow>(`
      UPDATE ${AUTH_USERS_TABLE}
      SET email=$2,
          name=COALESCE(NULLIF($3, ''), name),
          email_verified=TRUE,
          profile_image_url=$4,
          updated_at=now()
      WHERE id=$1
      RETURNING ${publicFields}
    `, [
      existingByGoogle.id,
      normalizeEmail(email),
      name.trim(),
      profileImageUrl ?? null,
    ]);
    return mapUser(rows[0]);
  }

  const existingByEmail = await findUserByEmail(email);
  if (existingByEmail) {
    const { rows } = await query<UserRow>(`
      UPDATE ${AUTH_USERS_TABLE}
      SET google_linked=TRUE,
          google_sub=$2,
          email_verified=TRUE,
          profile_image_url=$3,
          updated_at=now()
      WHERE id=$1
      RETURNING ${publicFields}
    `, [existingByEmail.id, googleSub, profileImageUrl ?? null]);
    return mapUser(rows[0]);
  }

  return createUser({
    name: name || email.split('@')[0] || 'User',
    email,
    role: 'user',
    emailVerified: true,
    googleLinked: true,
    googleSub,
    profileImageUrl,
  });
};

export const verifyPassword = async (identifier: string, password: string) => {
  const row = await findUserByIdentifier(identifier);
  if (!row || !row.password_hash) { return undefined; }
  if (row.status !== 'active') { return undefined; }
  if (!row.email_verified && !row.google_linked) { return undefined; }
  if (!passwordMatches(password, row.password_hash)) { return undefined; }
  if (!row.password_hash.startsWith('scrypt$')) {
    await query(`
      UPDATE ${AUTH_USERS_TABLE}
      SET password_hash=$2, updated_at=now()
      WHERE id=$1
    `, [row.id, hashPassword(password)]);
  }
  return mapUser(row);
};

export const updateUser = async (
  id: string,
  updates: Partial<{
    name: string
    email: string
    username: string
    password: string
    role: UserRole
    status: UserStatus
    emailVerified: boolean
    googleLinked: boolean
    googleSub: string | null
    mobileNumber: string | null
    mobileVerified: boolean
    profileImageUrl: string | null
    twoFactorEnabled: boolean
    totpEnabled: boolean
    totpSecret: string | null
    totpLastUsedCounter: number | null
    loginVerificationNonce: string | null
    wideGridEnabled: boolean
    videoPreviewMode: VideoPreviewMode
  }>,
) => {
  await ensureAuthTables();
  const setters: string[] = [];
  const values: (string | boolean | number | null)[] = [];
  const add = (field: string, value: string | boolean | number | null) => {
    values.push(value);
    setters.push(`${field}=$${values.length}`);
  };

  if (updates.name !== undefined) { add('name', updates.name.trim()); }
  if (updates.email !== undefined) { add('email', normalizeEmail(updates.email)); }
  if (updates.username !== undefined) { add('username', updates.username.trim() || null); }
  if (updates.password !== undefined) { add('password_hash', hashPassword(updates.password)); }
  if (updates.role !== undefined) { add('role', updates.role); }
  if (updates.status !== undefined) { add('status', updates.status); }
  if (updates.emailVerified !== undefined) { add('email_verified', updates.emailVerified); }
  if (updates.googleLinked !== undefined) { add('google_linked', updates.googleLinked); }
  if (updates.googleSub !== undefined) { add('google_sub', updates.googleSub); }
  if (updates.mobileNumber !== undefined) { add('mobile_number', updates.mobileNumber); }
  if (updates.mobileVerified !== undefined) { add('mobile_verified', updates.mobileVerified); }
  if (updates.profileImageUrl !== undefined) {
    add('profile_image_url', updates.profileImageUrl);
  }
  if (updates.twoFactorEnabled !== undefined) {
    add('two_factor_enabled', updates.twoFactorEnabled);
  }
  if (updates.totpEnabled !== undefined) { add('totp_enabled', updates.totpEnabled); }
  if (updates.totpSecret !== undefined) { add('totp_secret', updates.totpSecret); }
  if (updates.totpLastUsedCounter !== undefined) {
    add('totp_last_used_counter', updates.totpLastUsedCounter);
  }
  if (updates.loginVerificationNonce !== undefined) {
    add('login_verification_nonce', updates.loginVerificationNonce);
  }
  if (updates.wideGridEnabled !== undefined) {
    add('wide_grid_enabled', updates.wideGridEnabled);
  }
  if (updates.videoPreviewMode !== undefined) {
    add('video_preview_mode', updates.videoPreviewMode);
  }
  if (setters.length === 0) { throw new Error('No user changes supplied'); }
  values.push(id);
  const { rows } = await query<UserRow>(`
    UPDATE ${AUTH_USERS_TABLE}
    SET ${setters.join(', ')}, updated_at=now()
    WHERE id=$${values.length}
    RETURNING ${publicFields}
  `, values);
  if (!rows[0]) { throw new Error('User not found'); }
  return mapUser(rows[0]);
};

export const deleteUser = async (id: string) => {
  await ensureAuthTables();
  await query(`DELETE FROM ${AUTH_USERS_TABLE} WHERE id=$1`, [id]);
};

export const normalizeSriLankaMobile = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('94') && digits.length === 11) { return `+${digits}`; }
  if (digits.startsWith('0') && digits.length === 10) {
    return `+94${digits.slice(1)}`;
  }
  if (digits.length === 9 && digits.startsWith('7')) { return `+94${digits}`; }
  throw new Error('Enter a valid Sri Lankan mobile number');
};

export const createSmsVerificationCode = async (
  userId: string,
  mobileNumber: string,
  purpose: SmsVerificationPurpose,
) => {
  await ensureAuthTables();
  const code = generateCode();
  const normalizedMobile = normalizeSriLankaMobile(mobileNumber);
  await query(`
    UPDATE ${AUTH_SMS_CODES_TABLE}
    SET consumed_at=now()
    WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL
  `, [userId, purpose]);
  await query(`
    INSERT INTO ${AUTH_SMS_CODES_TABLE} (
      id, user_id, mobile_number, purpose, code_hash, expires_at
    ) VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' minutes')::interval)
  `, [
    crypto.randomUUID(),
    userId,
    normalizedMobile,
    purpose,
    hashSmsCode(userId, normalizedMobile, purpose, code),
    CODE_TTL_MINUTES,
  ]);
  return { code, mobileNumber: normalizedMobile };
};

export const verifySmsCode = async (
  userId: string,
  mobileNumber: string,
  code: string,
  purpose: SmsVerificationPurpose,
) => {
  await ensureAuthTables();
  const normalizedMobile = normalizeSriLankaMobile(mobileNumber);
  const { rows } = await query<{
    id: string
    code_hash: string
    attempts: number
    expires_at: Date
  }>(`
    SELECT id, code_hash, attempts, expires_at
    FROM ${AUTH_SMS_CODES_TABLE}
    WHERE user_id=$1 AND mobile_number=$2 AND purpose=$3 AND consumed_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  `, [userId, normalizedMobile, purpose]);
  const row = rows[0];
  if (!row || row.expires_at.getTime() < Date.now()) {
    throw new Error('Verification code is invalid or expired');
  }
  if (row.attempts >= 5) {
    throw new Error('Too many failed attempts. Request a new code.');
  }
  if (row.code_hash !== hashSmsCode(userId, normalizedMobile, purpose, code)) {
    await query(`
      UPDATE ${AUTH_SMS_CODES_TABLE} SET attempts=attempts + 1 WHERE id=$1
    `, [row.id]);
    throw new Error('Verification code is invalid');
  }
  await query(`UPDATE ${AUTH_SMS_CODES_TABLE} SET consumed_at=now() WHERE id=$1`, [row.id]);
  return normalizedMobile;
};

export const sendSmsVerificationCode = async ({
  mobileNumber,
  code,
}: {
  mobileNumber: string
  code: string
}) => {
  const token = process.env.TEXTLK_API_TOKEN || process.env.TEXT_LK_API_TOKEN;
  const senderId = process.env.TEXTLK_SENDER_ID ||
    process.env.TEXT_LK_SENDER_ID;
  if (!token) {
    console.log(`[auth] SMS code for ${mobileNumber}: ${code}`);
    return;
  }
  const response = await fetch('https://app.text.lk/api/v3/sms/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      recipient: mobileNumber.replace(/^\+/, ''),
      sender_id: senderId,
      type: 'plain',
      message: `Your Media Panel verification code is ${code}.`,
    }),
  });
  if (!response.ok) { throw new Error('Unable to send SMS code'); }
};

export const markTotpCounterUsed = async (userId: string, counter: number) => {
  await ensureAuthTables();
  const { rows } = await query<UserRow>(`
    UPDATE ${AUTH_USERS_TABLE}
    SET totp_last_used_counter=$2, updated_at=now()
    WHERE id=$1
    AND (
      totp_last_used_counter IS NULL OR
      totp_last_used_counter < $2
    )
    RETURNING *
  `, [userId, counter]);
  return Boolean(rows[0]);
};

export const createLoginVerificationChallenge = async (userId: string) => {
  await ensureAuthTables();
  const nonce = crypto.randomUUID();
  await query(`
    UPDATE ${AUTH_USERS_TABLE}
    SET login_verification_nonce=$2, updated_at=now()
    WHERE id=$1
  `, [userId, nonce]);
  return nonce;
};

export const clearLoginVerificationChallenge = async (
  userId: string,
  nonce?: string,
) => {
  await ensureAuthTables();
  if (nonce) {
    await query(`
      UPDATE ${AUTH_USERS_TABLE}
      SET login_verification_nonce=NULL, updated_at=now()
      WHERE id=$1 AND login_verification_nonce=$2
    `, [userId, nonce]);
    return;
  }
  await query(`
    UPDATE ${AUTH_USERS_TABLE}
    SET login_verification_nonce=NULL, updated_at=now()
    WHERE id=$1
  `, [userId]);
};

export const createVerificationCode = async (
  userId: string,
  email: string,
  purpose: VerificationPurpose,
) => {
  await ensureAuthTables();
  const code = generateCode();
  const normalizedEmail = normalizeEmail(email);
  await query(`
    UPDATE ${AUTH_CODES_TABLE}
    SET consumed_at=now()
    WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL
  `, [userId, purpose]);
  await query(`
    INSERT INTO ${AUTH_CODES_TABLE} (
      id, user_id, email, purpose, code_hash, expires_at
    ) VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' minutes')::interval)
  `, [
    crypto.randomUUID(),
    userId,
    normalizedEmail,
    purpose,
    hashCode(userId, normalizedEmail, purpose, code),
    CODE_TTL_MINUTES,
  ]);
  return code;
};

export const verifyCode = async (
  email: string,
  code: string,
  purpose: VerificationPurpose,
) => {
  await ensureAuthTables();
  const normalizedEmail = normalizeEmail(email);
  const { rows } = await query<{
    id: string
    user_id: string
    code_hash: string
    attempts: number
    expires_at: Date
  }>(`
    SELECT id, user_id, code_hash, attempts, expires_at
    FROM ${AUTH_CODES_TABLE}
    WHERE email=$1 AND purpose=$2 AND consumed_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  `, [normalizedEmail, purpose]);
  const row = rows[0];
  if (!row || row.expires_at.getTime() < Date.now()) {
    throw new Error('Verification code is invalid or expired');
  }
  if (row.attempts >= 5) {
    throw new Error('Too many failed attempts. Request a new code.');
  }
  if (row.code_hash !== hashCode(row.user_id, normalizedEmail, purpose, code.replace(/\D/g, ''))) {
    await query(`
      UPDATE ${AUTH_CODES_TABLE} SET attempts=attempts + 1 WHERE id=$1
    `, [row.id]);
    throw new Error('Verification code is invalid');
  }
  await query(`UPDATE ${AUTH_CODES_TABLE} SET consumed_at=now() WHERE id=$1`, [row.id]);
  return row.user_id;
};

export const sendVerificationEmail = async ({
  email,
  name,
  code,
  purpose,
}: {
  email: string
  name: string
  code: string
  purpose: VerificationPurpose
}) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL || process.env.RESEND_FROM;
  const subject = purpose === 'password-reset'
    ? 'Your Media Panel password reset code'
    : purpose === 'login'
      ? 'Your Media Panel sign-in code'
    : 'Verify your Media Panel account';
  const text = `Hello ${name || 'there'}, your Media Panel verification code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`;

  if (!apiKey) {
    console.log(`[auth] ${subject}: ${email} code=${code}`);
    return;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject,
      text,
    }),
  });
  if (!response.ok) { throw new Error('Unable to send verification email'); }
};
