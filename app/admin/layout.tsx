import AdminNav from '@/admin/AdminNav';
import AdminProcessingRunner from '@/admin/AdminProcessingRunner';
import AdminRegistrationRunner from '@/admin/AdminRegistrationRunner';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="mt-4 space-y-4">
      <AdminNav />
      <AdminRegistrationRunner />
      <AdminProcessingRunner />
      {children}
    </div>
  );
}
