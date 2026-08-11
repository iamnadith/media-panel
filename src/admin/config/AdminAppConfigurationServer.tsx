import AdminAppConfigurationClient from './AdminAppConfigurationClient';
import { APP_CONFIGURATION } from '@/app/config';
import { testConnectionsAction } from '@/admin/actions';
import { generateAuthSecret } from '@/auth';
import { getProcessingSettingsSafe } from '@/processing/settings';

export default async function AdminAppConfigurationServer({
  simplifiedView,
}: {
  simplifiedView?: boolean
}) {
  const [connectionErrors, secret, processingSettings] = await Promise.all([
    testConnectionsAction().catch(() => ({})),
    generateAuthSecret(),
    getProcessingSettingsSafe(),
  ]);

  return (
    <AdminAppConfigurationClient {...{
      ...APP_CONFIGURATION,
      ...connectionErrors,
      secret,
      processingSettings,
      simplifiedView,
    }} />
  );
}
