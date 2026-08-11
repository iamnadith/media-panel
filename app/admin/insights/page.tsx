import AdminAppInsights from '@/admin/insights/AdminAppInsights';
import AdminInfoPage from '@/admin/AdminInfoPage';
import BackendStatusCard from '@/admin/insights/BackendStatusCard';

export default async function AdminInsightsPage() {
  return <AdminInfoPage>
    <BackendStatusCard />
    <AdminAppInsights />
  </AdminInfoPage>;
}
