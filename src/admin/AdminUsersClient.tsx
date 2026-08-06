'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx/lite';
import { FiCopy, FiSettings, FiX } from 'react-icons/fi';
import type { AppUser } from '@/auth/users';
import { deleteUserAction, saveUserAction } from '@/auth/actions';
import AppGrid from '@/components/AppGrid';
import AdminTable from '@/admin/AdminTable';
import Modal from '@/components/Modal';
import UserAvatar from '@/components/UserAvatar';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import { ADMIN_CREATE_USER_EVENT } from './users/events';
import { toastSuccess } from '@/toast';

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

  const copyValue = useCallback(async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    toastSuccess(`${label} copied`);
  }, []);

  return (
    <Modal
      onClose={onClose}
      anchor="center"
      noPadding
      className={clsx(
        'sm:w-[min(680px,92vw)] max-h-[calc(100vh-2rem)] overflow-y-auto',
        'rounded-xl bg-white dark:bg-black',
      )}
    >
      <div className="divide-y divide-medium">
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-white p-4 dark:bg-black sm:p-5">
          <UserAvatar
            name={user?.name || 'New user'}
            email={user?.email}
            profileImageUrl={user?.profileImageUrl}
            sizeClass="size-11"
            textClassName="text-sm"
            showInitialsFallback
          />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-main">
              {user?.name || 'Add user'}
            </div>
            <div className="truncate text-sm text-dim">
              {user?.email || 'Create a new panel account'}
            </div>
            {user &&
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className={badgeClassName(user.role)}>{user.role}</span>
                <span className={badgeClassName(user.status)}>{user.status}</span>
                {isCurrentUser &&
                  <span className={badgeClassName('current')}>you</span>}
              </div>}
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

        <form action={submit} className="space-y-5 p-4 sm:p-5">
          {user && <input type="hidden" name="id" value={user.id} />}

          <section className="space-y-3">
            <div>
              <h2 className="font-medium text-main">Identity</h2>
              <p className="text-xs text-dim">Profile and contact details.</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-dim">
                <span>Name</span>
                <input
                  name="name"
                  defaultValue={user?.name}
                  placeholder="Full name"
                  className="w-full text-main"
                  required
                />
              </label>
              <label className="space-y-1 text-xs text-dim">
                <span>Email</span>
                <input
                  name="email"
                  defaultValue={user?.email}
                  placeholder="name@example.com"
                  type="email"
                  className="w-full text-main"
                  required
                />
              </label>
              <label className="space-y-1 text-xs text-dim">
                <span>Username</span>
                <input
                  name="username"
                  defaultValue={user?.username}
                  placeholder="Optional username"
                  className="w-full text-main"
                />
              </label>
              <label className="space-y-1 text-xs text-dim">
                <span>Mobile number</span>
                <input
                  name="mobileNumber"
                  defaultValue={user?.mobileNumber}
                  placeholder="Optional mobile number"
                  className="w-full text-main"
                />
              </label>
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="font-medium text-main">Access</h2>
              <p className="text-xs text-dim">Role and account availability.</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-dim">
                <span>Role</span>
                <select
                  name="role"
                  defaultValue={user?.role ?? 'user'}
                  className="w-full text-main"
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="superadmin">Super admin</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-dim">
                <span>Status</span>
                <select
                  name="status"
                  defaultValue={user?.status ?? 'active'}
                  className="w-full text-main"
                  disabled={isCurrentUser}
                >
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
                {isCurrentUser &&
                  <input type="hidden" name="status" value={user?.status} />}
              </label>
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="font-medium text-main">Security</h2>
              <p className="text-xs text-dim">
                Verification, sign-in protection, and password reset.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                {
                  name: 'emailVerified',
                  label: 'Email verified',
                  checked: user?.emailVerified ?? true,
                },
                {
                  name: 'mobileVerified',
                  label: 'Mobile verified',
                  checked: user?.mobileVerified ?? false,
                },
                {
                  name: 'twoFactorEnabled',
                  label: 'Two-factor enabled',
                  checked: user?.twoFactorEnabled ?? false,
                },
              ].map(option =>
                <label
                  key={option.name}
                  className={clsx(
                    'flex items-center gap-2 rounded-md border border-medium',
                    'px-3 py-2.5 text-sm text-main',
                  )}
                >
                  <input
                    type="checkbox"
                    name={option.name}
                    value="true"
                    defaultChecked={option.checked}
                  />
                  <span>{option.label}</span>
                </label>,
              )}
            </div>
            <label className="block space-y-1 text-xs text-dim">
              <span>{user ? 'Set a new password' : 'Password'}</span>
              <input
                name="password"
                placeholder={user
                  ? 'Leave blank to keep the current password'
                  : 'At least 8 characters with upper, lower, and number'}
                type="password"
                className="w-full text-main"
                required={!user}
              />
            </label>
            {user &&
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className={badgeClassName('info')}>
                  Google {user.googleLinked ? 'linked' : 'not linked'}
                </span>
                <span className={badgeClassName('info')}>
                  Authenticator {user.totpEnabled ? 'configured' : 'not configured'}
                </span>
              </div>}
          </section>

          {user &&
            <section className="space-y-3">
              <div>
                <h2 className="font-medium text-main">Account information</h2>
                <p className="text-xs text-dim">
                  Created {user.createdAt.toLocaleString()} · Updated{' '}
                  {user.updatedAt.toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="button inline-flex items-center gap-2"
                  onClick={() => void copyValue('User ID', user.id)}
                >
                  <FiCopy size={14} /> Copy user ID
                </button>
                <button
                  type="button"
                  className="button inline-flex items-center gap-2"
                  onClick={() => void copyValue('Email', user.email)}
                >
                  <FiCopy size={14} /> Copy email
                </button>
              </div>
            </section>}

          <div className="flex items-center justify-end border-t border-medium pt-4">
            <SubmitButtonWithStatus className="justify-center">
              {user ? 'Save changes' : 'Create user'}
            </SubmitButtonWithStatus>
          </div>
        </form>

        {user &&
          <div className="space-y-3 p-4 sm:p-5">
            <div>
              <h2 className="font-medium text-red-600 dark:text-red-400">
                Danger zone
              </h2>
              <p className="text-xs text-dim">
                {isCurrentUser
                  ? 'You cannot delete the account currently signed in.'
                  : 'Deleting this user permanently removes their panel access.'}
              </p>
            </div>
            <form action={remove} className="flex justify-end">
              <input type="hidden" name="id" value={user.id} />
              <SubmitButtonWithStatus
                disabled={isCurrentUser}
                confirmText={`Delete ${user.email}?`}
                className={clsx(
                  'justify-center border-red-300 text-red-600',
                  'dark:border-red-800 dark:text-red-400',
                )}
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
                  <div className="flex shrink-0 items-center justify-end">
                    <button
                      type="button"
                      onClick={() => setEditorUser(user)}
                      className={clsx(
                        'inline-flex size-8 shrink-0 items-center justify-center',
                        'rounded-md border border-medium bg-transparent',
                        'text-dim shadow-none transition-colors',
                        'hover:bg-dim hover:text-main active:bg-medium',
                      )}
                      aria-label={`Manage ${user.name}`}
                      title="Manage user"
                    >
                      <FiSettings className="block" size={15} />
                    </button>
                  </div>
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
