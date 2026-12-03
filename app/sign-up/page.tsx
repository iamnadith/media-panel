import { SignUpForm } from '@/auth/AuthFlowForms';
import { auth } from '@/auth/server';
import { PATH_ADMIN, PATH_ROOT, PATH_SETUP, PATH_SIGN_IN } from '@/app/path';
import { redirect } from 'next/navigation';
import AuthPageShell from '@/auth/AuthPageShell';
import { getPageAccessForAuthorization } from '@/auth/site-access';
import { pathForAuthCallback } from '@/auth/redirects';

export const dynamic = 'force-dynamic';

export default async function SignUpPage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const pageAccess = await getPageAccessForAuthorization();
  if (!pageAccess.hasActiveSuperAdmin) { redirect(PATH_SETUP); }
  if (!pageAccess.siteAccess.newRegistrationsEnabled) {
    if (pageAccess.siteAccess.siteVisibility === 'private') {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(await searchParams ?? {})) {
        for (const item of Array.isArray(value) ? value : [value]) {
          if (item !== undefined) { query.append(key, item); }
        }
      }
      const suffix = query.size ? `?${query}` : '';
      redirect(pathForAuthCallback(PATH_SIGN_IN, `/sign-up${suffix}`));
    }
    redirect(PATH_SIGN_IN);
  }
  const session = await auth();
  if (session?.user?.status === 'active') {
    redirect(
      session.user.role === 'admin' || session.user.role === 'superadmin'
        ? PATH_ADMIN
        : PATH_ROOT,
    );
  }
  return (
    <AuthPageShell>
      <SignUpForm />
    </AuthPageShell>
  );
}
