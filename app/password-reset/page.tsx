import { PasswordResetForm } from '@/auth/AuthFlowForms';
import { clsx } from 'clsx/lite';

export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string, sent?: string }>
}) {
  const { email, sent } = await searchParams;
  return (
    <div className={clsx(
      'fixed top-0 left-0 right-0 bottom-0',
      'flex items-center justify-center flex-col gap-8',
    )}>
      <PasswordResetForm initialEmail={email} codeSent={sent === '1'} />
    </div>
  );
}
