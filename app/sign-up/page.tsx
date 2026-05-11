import { SignUpForm } from '@/auth/AuthFlowForms';
import { auth } from '@/auth/server';
import { PATH_ADMIN } from '@/app/path';
import { clsx } from 'clsx/lite';
import { redirect } from 'next/navigation';

export default async function SignUpPage() {
  const session = await auth();
  if (session?.user) { redirect(PATH_ADMIN); }
  return (
    <div className={clsx(
      'min-h-screen px-3 py-24',
      'flex items-center justify-center',
    )}>
      <SignUpForm />
    </div>
  );
}
