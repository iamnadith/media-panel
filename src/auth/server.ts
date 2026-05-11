import { isPathProtected } from '@/app/path';
import NextAuth, { User } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import {
  AppUser,
  ensureAuthTables,
  markTotpCounterUsed,
  upsertGoogleUser,
  verifyPassword,
  verifyCode,
  verifySmsCode,
} from './users';
import { verifyTotpCodeWithCounter } from './totp';

const toAuthUser = (user: AppUser): User & {
  id: string
  role: string
} => ({
  id: user.id,
  email: user.email,
  name: user.name,
  image: user.profileImageUrl,
  role: user.role,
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
            } else if (user.totpEnabled && user.totpSecret) {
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
      if (!email || !googleSub) { return false; }
      await upsertGoogleUser({
        googleSub,
        email,
        name: profile?.name ?? email.split('@')[0] ?? 'User',
        profileImageUrl: 'picture' in profile
          ? `${profile.picture ?? ''}` || undefined
          : undefined,
      });
      return true;
    },
    async jwt({ token, user, account, profile }) {
      if (user) {
        token.id = user.id;
        token.role = 'role' in user ? user.role : 'admin';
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
        token.id = appUser.id;
        token.role = appUser.role;
        token.picture = appUser.profileImageUrl;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.image = token.picture as string | null | undefined;
      }
      return session;
    },
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;

      const isUrlProtected = isPathProtected(pathname);
      const isUserLoggedIn = !!auth?.user;
      const isAdminPath = pathname.startsWith('/admin');
      const isAdmin =
        auth?.user?.role === 'admin' ||
        auth?.user?.role === 'superadmin' ||
        (
          Boolean(process.env.ADMIN_EMAIL) &&
          auth?.user?.email === process.env.ADMIN_EMAIL
        );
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
  if (session?.user) {
    return callback();
  } else {
    throw new Error('Unauthorized server action request');
  }
};
