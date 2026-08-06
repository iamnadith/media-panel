import { auth } from '@/auth/server';
import { getUsersPageAction } from '@/auth/actions';
import type { AppUser } from '@/auth/users';
import AdminUsersClient from '@/admin/AdminUsersClient';
import { redirect } from 'next/navigation';
import { PATH_ADMIN_USERS } from '@/app/path';

const USERS_PAGE_SIZE = 20;

const getPageNumber = (page?: string | string[]) => {
  const value = Array.isArray(page) ? page[0] : page;
  const parsed = Number.parseInt(value || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const pageNumber = getPageNumber((await searchParams).page);
  const offset = (pageNumber - 1) * USERS_PAGE_SIZE;
  const [session, userPage] = await Promise.all([
    auth(),
    getUsersPageAction(USERS_PAGE_SIZE, offset)
      .catch(() => ({ users: [], total: 0 })),
  ]);
  const pageCount = Math.max(1, Math.ceil(userPage.total / USERS_PAGE_SIZE));
  if (pageNumber > pageCount) {
    redirect(pageCount <= 1
      ? PATH_ADMIN_USERS
      : `${PATH_ADMIN_USERS}?page=${pageCount}`);
  }

  return (
    <AdminUsersClient
      users={userPage.users as AppUser[]}
      totalUsers={userPage.total}
      pageNumber={pageNumber}
      pageSize={USERS_PAGE_SIZE}
      currentUserId={session?.user?.id}
    />
  );
}
