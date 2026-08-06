import { VerifyEmailForm } from '@/auth/AuthFlowForms';
import AuthPageShell from '@/auth/AuthPageShell';

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>
}) {
  const { email } = await searchParams;
  return (
    <AuthPageShell>
      <VerifyEmailForm initialEmail={email} />
    </AuthPageShell>
  );
}
