import { PATH_ADMIN_MEDIA } from '@/app/path';
import { redirect } from 'next/navigation';

export const maxDuration = 60;

export default async function AdminProcessingPage() {
  redirect(PATH_ADMIN_MEDIA);
}
