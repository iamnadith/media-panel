import { SignUpForm } from '@/auth/AuthFlowForms';
import { auth } from '@/auth/server';
import { PATH_ADMIN, PATH_SETUP } from '@/app/path';
import { redirect } from 'next/navigation';
import AuthPageShell from '@/auth/AuthPageShell';
import { hasActiveSuperAdmin } from '@/auth/users';

export default async function SignUpPage() {
  if (!(await hasActiveSuperAdmin())) { redirect(PATH_SETUP); }
  const session = await auth();
  if (session?.user) { redirect(PATH_ADMIN); }
  return (
    <AuthPageShell>
      <SignUpForm />
    </AuthPageShell>
  );
}
