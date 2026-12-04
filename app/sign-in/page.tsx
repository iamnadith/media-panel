import { auth } from '@/auth/server';
import SignInForm from '@/auth/SignInForm';
import { PATH_ADMIN, PATH_ROOT, PATH_SETUP, PATH_VERIFY_LOGIN } from '@/app/path';
import { clsx } from 'clsx/lite';
import { redirect } from 'next/navigation';
import BackLink from '@/components/BackLink';
import { IoArrowBack } from 'react-icons/io5';
import { getAppText } from '@/i18n/state/server';
import AuthPageShell from '@/auth/AuthPageShell';
import { isGoogleAuthConfigured } from '@/auth/config';
import { getPageAccessForAuthorization } from '@/auth/site-access';
import { KEY_CALLBACK_URL } from '@/auth';
import { getAuthCallbackPath, pathForAuthCallback } from '@/auth/redirects';
import { isLocalAuthBypassRequested } from '@/auth/local-audit-bypass';

export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (isLocalAuthBypassRequested()) { redirect(PATH_ROOT); }
  const pageAccessRequest = getPageAccessForAuthorization();
  // Start session validation during the independent site-access read. Keep
  // setup redirects ahead of any error from the speculative session read.
  const sessionRequest = Promise.resolve().then(() => auth()).then(
    session => ({ session }),
    (error: unknown) => ({ error }),
  );
  const pageAccess = await pageAccessRequest;
  if (!pageAccess.hasActiveSuperAdmin) { redirect(PATH_SETUP); }
  const sessionResult = await sessionRequest;
  if ('error' in sessionResult) { throw sessionResult.error; }
  const { session } = sessionResult;

  const activeUser = session?.user?.status === 'active' ? session.user : undefined;

  if (activeUser) {
    const callback = getAuthCallbackPath((await searchParams)[KEY_CALLBACK_URL]);
    if (activeUser.twoFactorPending) {
      redirect(pathForAuthCallback(PATH_VERIFY_LOGIN, callback));
    }
    const fallback = activeUser.role === 'admin' || activeUser.role === 'superadmin'
      ? PATH_ADMIN
      : PATH_ROOT;
    redirect(callback ?? fallback);
  }

  const siteAccessSettings = pageAccess.siteAccess;
  const isPublicSite = siteAccessSettings.siteVisibility === 'public';
  const homeLabel = isPublicSite ? (await getAppText()).nav.home : undefined;
  
  return (
    <AuthPageShell>
      <SignInForm
        googleSignInEnabled={isGoogleAuthConfigured()}
        newRegistrationsEnabled={
          siteAccessSettings.newRegistrationsEnabled
        }
      />
      {isPublicSite && <BackLink
        href={PATH_ROOT}
        matchPath
        className={clsx(
          'flex items-center gap-2.5',
          'font-sans text-sm font-medium text-medium',
        )}
      >
        <IoArrowBack className="translate-y-[1px]" />
        {homeLabel}
      </BackLink>}
    </AuthPageShell>
  );
}
