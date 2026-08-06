import { auth } from '@/auth/server';
import CompleteSignInVerificationForm from '@/auth/CompleteSignInVerificationForm';
import { PATH_ADMIN, PATH_SIGN_IN } from '@/app/path';
import { redirect } from 'next/navigation';
import { clsx } from 'clsx/lite';
import { findUserById } from '@/auth/users';
import type { TwoFactorMethod } from '@/auth';

export default async function VerifyLoginPage() {
  const session = await auth();

  if (!session?.user) {
    redirect(PATH_SIGN_IN);
  }

  if (!session.user.twoFactorPending) {
    redirect(PATH_ADMIN);
  }

  const user = session.user.id && session.user.id !== 'env-admin'
    ? await findUserById(session.user.id)
    : undefined;
  const availableMethods: TwoFactorMethod[] = [
    ...(user?.totpEnabled ? ['authenticator' as const] : []),
    'email',
    ...(user?.mobileVerified && user.mobileNumber ? ['sms' as const] : []),
  ];
  const defaultMethod: TwoFactorMethod = user?.totpEnabled
    ? 'authenticator'
    : 'email';

  return (
    <div className={clsx(
      'fixed top-0 left-0 right-0 bottom-0',
      'flex items-center justify-center flex-col gap-8',
    )}>
      <CompleteSignInVerificationForm
        defaultMethod={defaultMethod}
        availableMethods={availableMethods}
      />
    </div>
  );
}
