import crypto from 'crypto';
import {
  buildTwoFactorResponse,
  KEY_2FA_REQUIRED,
  parseTwoFactorResponse,
} from '@/auth';
import { hashPassword, passwordMatches } from '@/auth/password';

describe('password storage', () => {
  it('creates salted scrypt hashes and verifies them', () => {
    const first = hashPassword('StrongPass1');
    const second = hashPassword('StrongPass1');

    expect(first).toMatch(/^scrypt\$[a-f0-9]+\$[a-f0-9]+$/);
    expect(first).not.toBe(second);
    expect(passwordMatches('StrongPass1', first)).toBe(true);
    expect(passwordMatches('WrongPass1', first)).toBe(false);
  });

  it('accepts legacy sha256 hashes for automatic migration at login', () => {
    const legacy = crypto
      .createHash('sha256')
      .update('StrongPass1')
      .digest('hex');

    expect(passwordMatches('StrongPass1', legacy)).toBe(true);
    expect(passwordMatches('WrongPass1', legacy)).toBe(false);
  });
});

describe('two-factor method state', () => {
  it('keeps the preferred and available methods in the challenge', () => {
    const response = buildTwoFactorResponse(
      KEY_2FA_REQUIRED,
      'authenticator',
      ['authenticator', 'email', 'sms'],
    );

    expect(parseTwoFactorResponse(response)).toEqual({
      state: KEY_2FA_REQUIRED,
      preferred: 'authenticator',
      available: ['authenticator', 'email', 'sms'],
    });
  });
});
