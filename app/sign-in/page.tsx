import { auth } from '@/auth/server';
import SignInForm from '@/auth/SignInForm';
import { PATH_ADMIN, PATH_ROOT, PATH_VERIFY_LOGIN } from '@/app/path';
import { clsx } from 'clsx/lite';
import { redirect } from 'next/navigation';
import LinkWithStatus from '@/components/LinkWithStatus';
import { IoArrowBack } from 'react-icons/io5';
import { getAppText } from '@/i18n/state/server';
import AuthPageShell from '@/auth/AuthPageShell';

export default async function SignInPage() {
  const session = await auth();

  if (session?.user?.twoFactorPending) {
    redirect(PATH_VERIFY_LOGIN);
  }

  if (session?.user) {
    redirect(PATH_ADMIN);
  }

  const appText = await getAppText();
  
  return (
    <AuthPageShell>
      <SignInForm />
      <LinkWithStatus
        href={PATH_ROOT}
        className={clsx(
          'flex items-center gap-2.5',
          'text-lg',
        )}
      >
        <IoArrowBack className="translate-y-[1px]" />
        {appText.nav.home}
      </LinkWithStatus>
    </AuthPageShell>
  );
}
