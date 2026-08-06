'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx/lite';
import { FiMoreHorizontal, FiX } from 'react-icons/fi';
import type { AppUser } from '@/auth/users';
import { deleteUserAction, saveUserAction } from '@/auth/actions';
import AppGrid from '@/components/AppGrid';
import AdminTable from '@/admin/AdminTable';
import Modal from '@/components/Modal';
import UserAvatar from '@/components/UserAvatar';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import { ADMIN_CREATE_USER_EVENT } from './users/events';

const badgeClassName = (value: string) => clsx(
  'shrink-0 rounded-sm px-[5px] py-[3px]',
  'text-xs leading-none uppercase',
  value === 'disabled'
    ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
    : 'bg-gray-100 text-gray-600 dark:bg-gray-900 dark:text-gray-300',
);

function UserEditor({
  user,
  isCurrentUser,
  onClose,
}: {
  user?: AppUser
  isCurrentUser: boolean
  onClose: () => void
}) {
  const router = useRouter();
  const submit = useCallback(async (formData: FormData) => {
    await saveUserAction(formData);
    onClose();
    router.refresh();
  }, [onClose, router]);
  const remove = useCallback(async (formData: FormData) => {
    await deleteUserAction(formData);
    onClose();
    router.refresh();
  }, [onClose, router]);

  return (
    <Modal onClose={onClose} anchor="top" className="sm:w-[min(620px,90vw)]">
      <div className="space-y-4 p-2 sm:p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="font-bold text-main">
            {user ? 'User options' : 'Add user'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={clsx(
              'inline-flex size-7 items-center justify-center',
              'text-dim hover:text-main',
            )}
            aria-label="Close user options"
          >
            <FiX size={18} />
          </button>
        </div>
        <form action={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {user && <input type="hidden" name="id" value={user.id} />}
          <input
            name="name"
            defaultValue={user?.name}
            placeholder="Name"
            className="w-full"
            required
          />
          <input
            name="email"
            defaultValue={user?.email}
            placeholder="Email"
            type="email"
            className="w-full"
            required
          />
          <input
            name="username"
            defaultValue={user?.username}
            placeholder="Username"
            className="w-full"
          />
          <input
            name="mobileNumber"
            defaultValue={user?.mobileNumber}
            placeholder="Mobile number"
            className="w-full"
          />
          <select
            name="role"
            defaultValue={user?.role ?? 'user'}
            className="w-full"
          >
            <option value="user">User</option>
            <option value="admin">Admin</option>
            <option value="superadmin">Super admin</option>
          </select>
          <select
            name="status"
            defaultValue={user?.status ?? 'active'}
            className="w-full"
          >
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
          <input
            name="password"
            placeholder={user ? 'New password (optional)' : 'Password'}
            type="password"
            className="w-full sm:col-span-2"
            required={!user}
          />
          <div className="flex items-center justify-end sm:col-span-2">
            <SubmitButtonWithStatus className="justify-center">
              {user ? 'Save changes' : 'Create user'}
            </SubmitButtonWithStatus>
          </div>
        </form>
        {user &&
          <div className="border-t border-medium pt-3">
            <form action={remove} className="flex justify-end">
              <input type="hidden" name="id" value={user.id} />
              <SubmitButtonWithStatus
                disabled={isCurrentUser}
                confirmText={`Delete ${user.email}?`}
                styleAs="link"
                className="text-red-600 dark:text-red-400"
              >
                Delete user
              </SubmitButtonWithStatus>
            </form>
          </div>}
      </div>
    </Modal>
  );
}

export default function AdminUsersClient({
  users,
  currentUserId,
}: {
  users: AppUser[]
  currentUserId?: string
}) {
  const [editorUser, setEditorUser] = useState<AppUser | null | undefined>();
  const closeEditor = useCallback(() => setEditorUser(undefined), []);

  useEffect(() => {
    const openCreateUser = () => setEditorUser(null);
    window.addEventListener(ADMIN_CREATE_USER_EVENT, openCreateUser);
    return () => window.removeEventListener(
      ADMIN_CREATE_USER_EVENT,
      openCreateUser,
    );
  }, []);

  return (
    <AppGrid
      contentMain={
        <>
          {users.length === 0
            ? <div className="text-sm text-dim">No users.</div>
            : <AdminTable>
              {users.map(user =>
                <Fragment key={user.id}>
                  <UserAvatar
                    name={user.name}
                    email={user.email}
                    profileImageUrl={user.profileImageUrl}
                    sizeClass="size-9"
                    textClassName="text-xs"
                    showInitialsFallback
                  />
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-main">{user.name}</div>
                      <div className="truncate text-xs text-dim">
                        {user.email}
                      </div>
                    </div>
                    <div
                      className="hidden shrink-0 items-center gap-1.5 sm:flex"
                    >
                      <span className={badgeClassName(user.role)}>
                        {user.role}
                      </span>
                      {user.status !== 'active' &&
                      <span className={badgeClassName(user.status)}>
                        {user.status}
                      </span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditorUser(user)}
                    className={clsx(
                      'inline-flex size-7 items-center justify-center',
                      'rounded-sm',
                      'text-dim hover:bg-dim hover:text-main active:bg-medium',
                    )}
                    aria-label={`Options for ${user.name}`}
                    title="User options"
                  >
                    <FiMoreHorizontal size={18} />
                  </button>
                </Fragment>,
              )}
            </AdminTable>}
          {editorUser !== undefined &&
            <UserEditor
              key={editorUser?.id ?? 'new-user'}
              user={editorUser ?? undefined}
              isCurrentUser={editorUser?.id === currentUserId}
              onClose={closeEditor}
            />}
        </>
      }
    />
  );
}
