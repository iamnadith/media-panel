import {
  isPathProtected,
  PATH_ADMIN,
  PATH_SIGN_IN,
  PATH_VERIFY_LOGIN,
} from '@/app/path';
import NextAuth, { User } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import {
  AppUser,
  clearLoginVerificationChallenge,
  createLoginVerificationChallenge,
  ensureAuthTables,
  findUserById,
  markTotpCounterUsed,
  upsertGoogleUser,
  verifyPassword,
  verifyCode,
  verifySmsCode,
} from './users';
import { verifyTotpCodeWithCounter } from './totp';
import {
  isDatabaseQuotaExceededError,
  normalizeDatabaseErrorMessage,
} from '@/db/errors';
const toAuthUser = (user: AppUser): User & {
  id: string
  role: string
} => ({
  id: user.id,
  email: user.email,
  name: user.name,
  image: user.profileImageUrl,
  role: user.role,
  twoFactorPending: false,
});

export const {
  handlers: { GET, POST },
  signIn,
  signOut,
  auth,
} = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email or username', type: 'text' },
        password: { label: 'Password', type: 'password' },
        twoFactorCode: { label: '2FA code', type: 'text' },
        twoFactorMethod: { label: '2FA method', type: 'text' },
      },
      async authorize({ email, password, twoFactorCode, twoFactorMethod }) {
        await ensureAuthTables().catch(() => undefined);

        if (typeof email === 'string' && typeof password === 'string') {
          const user = await verifyPassword(email, password).catch(() => undefined);
          if (user) {
            if (typeof twoFactorCode !== 'string') { return null; }
            if (twoFactorMethod === 'sms') {
              if (!user.mobileVerified || !user.mobileNumber) { return null; }
              const verified = await verifySmsCode(
                  user.id,
                  user.mobileNumber,
                  twoFactorCode,
                  'login',
                )
                .then(() => true)
                .catch(() => false);
              if (!verified) { return null; }
            } else if (twoFactorMethod === 'authenticator') {
              if (!user.totpEnabled || !user.totpSecret) { return null; }
              const result = verifyTotpCodeWithCounter(
                user.totpSecret,
                twoFactorCode,
              );
              if (!result.valid || result.counter === null) { return null; }
              const used = await markTotpCounterUsed(user.id, result.counter);
              if (!used) { return null; }
            } else if (twoFactorMethod === 'email') {
              const verifiedUserId = await verifyCode(
                  user.email,
                  twoFactorCode,
                  'login',
                )
                .catch(() => undefined);
              if (verifiedUserId !== user.id) { return null; }
            } else {
              return null;
            }
          }
          if (user) { return toAuthUser(user); }
        }

        if (
          process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL === email &&
          process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD === password
        ) {
          const user: User = {
            id: 'env-admin',
            email,
            name: 'Admin User',
          };
          return user;
        } else {
          return null;
        }
      },
    }),
    Google,
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== 'google') { return true; }
      const email = profile?.email;
      const googleSub = profile?.sub;
      return Boolean(email && googleSub);
    },
    async jwt({ token, user, account, profile }) {
      try {
        if (user) {
          token.id = user.id;
          token.role = 'role' in user ? user.role : 'admin';
          token.twoFactorPending = 'twoFactorPending' in user
            ? Boolean(user.twoFactorPending)
            : false;
          token.loginVerificationNonce = undefined;
        }
        if (account?.provider === 'google' && profile?.sub && profile.email) {
          const appUser = await upsertGoogleUser({
            googleSub: profile.sub,
            email: profile.email,
            name: profile.name ?? profile.email.split('@')[0] ?? 'User',
            profileImageUrl: 'picture' in profile
              ? `${profile.picture ?? ''}` || undefined
              : undefined,
          });
          const loginVerificationNonce = appUser.twoFactorEnabled
            ? await createLoginVerificationChallenge(appUser.id)
            : undefined;
          if (!loginVerificationNonce) {
            await clearLoginVerificationChallenge(appUser.id);
          }
          token.id = appUser.id;
          token.role = appUser.role;
          token.picture = appUser.profileImageUrl;
          token.twoFactorPending = Boolean(loginVerificationNonce);
          token.loginVerificationNonce = loginVerificationNonce;
        }
        if (token.id && token.id !== 'env-admin') {
          const appUser = await findUserById(token.id as string);
          if (!appUser) {
            token.twoFactorPending = false;
            token.loginVerificationNonce = undefined;
            return token;
          }
          token.role = appUser.role;
          token.picture = appUser.profileImageUrl;
          token.twoFactorPending = Boolean(
            token.loginVerificationNonce &&
            appUser.loginVerificationNonce === token.loginVerificationNonce,
          );
          if (!token.twoFactorPending) {
            token.loginVerificationNonce = undefined;
          }
        }
        return token;
      } catch (error) {
        if (isDatabaseQuotaExceededError(error)) {
          if (token.id) {
            return token;
          }
          throw new Error(normalizeDatabaseErrorMessage(
            error,
            'Sign in is temporarily unavailable',
          ));
        }
        throw error;
      }
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.image = token.picture as string | null | undefined;
        session.user.twoFactorPending = Boolean(token.twoFactorPending);
      }
      return session;
    },
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;

      const isUrlProtected = isPathProtected(pathname);
      const isUserLoggedIn = !!auth?.user;
      const isPendingTwoFactor = Boolean(auth?.user?.twoFactorPending);
      const isAdminPath = pathname.startsWith('/admin');
      const isVerifyLoginPath = pathname.startsWith(PATH_VERIFY_LOGIN);
      const isAdmin =
        auth?.user?.role === 'admin' ||
        auth?.user?.role === 'superadmin' ||
        (
          Boolean(process.env.ADMIN_EMAIL) &&
          auth?.user?.email === process.env.ADMIN_EMAIL
        );
      if (isPendingTwoFactor && isUrlProtected && !isVerifyLoginPath) {
        return Response.redirect(new URL(PATH_VERIFY_LOGIN, request.nextUrl));
      }
      if (isUserLoggedIn && !isPendingTwoFactor && isVerifyLoginPath) {
        return Response.redirect(new URL(PATH_ADMIN, request.nextUrl));
      }
      const isRequestAuthorized = !isUrlProtected ||
        (isAdminPath ? isAdmin : isUserLoggedIn);

      return isRequestAuthorized;
    },
  },
  pages: {
    signIn: '/sign-in',
  },
});

export const runAuthenticatedAdminServerAction = async <T>(
  callback: () => T,
): Promise<T> => {
  const session = await auth();
  const isAdmin =
    session?.user?.role === 'admin' ||
    session?.user?.role === 'superadmin' ||
    (
      Boolean(process.env.ADMIN_EMAIL) &&
      session?.user?.email === process.env.ADMIN_EMAIL
    );
  if (isAdmin) {
    return callback();
  } else {
    throw new Error('Unauthorized server action request');
  }
};
