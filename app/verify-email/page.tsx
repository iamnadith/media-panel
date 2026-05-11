import { VerifyEmailForm } from '@/auth/AuthFlowForms';
import { clsx } from 'clsx/lite';

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>
}) {
  const { email } = await searchParams;
  return (
    <div className={clsx(
      'fixed top-0 left-0 right-0 bottom-0',
      'flex items-center justify-center flex-col gap-8',
    )}>
      <VerifyEmailForm initialEmail={email} />
    </div>
  );
}
