import { SignUpForm } from '@/auth/AuthFlowForms';
import { auth } from '@/auth/server';
import { PATH_ADMIN } from '@/app/path';
import { redirect } from 'next/navigation';
import AuthPageShell from '@/auth/AuthPageShell';

export default async function SignUpPage() {
  const session = await auth();
  if (session?.user) { redirect(PATH_ADMIN); }
  return (
    <AuthPageShell>
      <SignUpForm />
    </AuthPageShell>
  );
}
