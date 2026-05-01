import AdminNav from '@/admin/AdminNav';
import AdminUploadPanel from '@/admin/upload/AdminUploadPanel';
import { PRESERVE_ORIGINAL_UPLOADS } from '@/app/config';
import { revalidatePath } from 'next/cache';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="mt-4 space-y-4">
      <AdminNav />
      <AdminUploadPanel
        shouldResize={!PRESERVE_ORIGINAL_UPLOADS}
        onLastUpload={async () => {
          'use server';
          revalidatePath('/admin', 'layout');
        }}
      />
      {children}
    </div>
  );
}
