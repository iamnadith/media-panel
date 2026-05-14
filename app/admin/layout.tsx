import AdminNav from '@/admin/AdminNav';
import AdminProcessingRunner from '@/admin/AdminProcessingRunner';
import AdminRegistrationRunner from '@/admin/AdminRegistrationRunner';
import { PROCESSING_ORCHESTRATOR_ENABLED } from '@/app/config';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="mt-4 space-y-4">
      <AdminNav />
      {!PROCESSING_ORCHESTRATOR_ENABLED && <AdminRegistrationRunner />}
      <AdminProcessingRunner />
      {children}
    </div>
  );
}
