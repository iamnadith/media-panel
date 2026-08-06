import { PasswordResetForm } from '@/auth/AuthFlowForms';
import AuthPageShell from '@/auth/AuthPageShell';

export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string, sent?: string }>
}) {
  const { email, sent } = await searchParams;
  return (
    <AuthPageShell>
      <PasswordResetForm initialEmail={email} codeSent={sent === '1'} />
    </AuthPageShell>
  );
}
