import { auth } from '@/auth/server';
import { getUsersAction } from '@/auth/actions';
import type { AppUser } from '@/auth/users';
import AdminUsersClient from '@/admin/AdminUsersClient';

export default async function AdminUsersPage() {
  const [session, users] = await Promise.all([
    auth(),
    getUsersAction().catch(() => []),
  ]);

  return (
    <AdminUsersClient
      users={users as AppUser[]}
      currentUserId={session?.user?.id}
    />
  );
}
