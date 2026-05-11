import { auth } from '@/auth/server';
import {
  deleteUserAction,
  getUsersAction,
  saveUserAction,
} from '@/auth/actions';
import type { AppUser } from '@/auth/users';
import AdminTable from '@/admin/AdminTable';
import Container from '@/components/Container';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import { clsx } from 'clsx/lite';

export default async function AdminUsersPage() {
  const [session, users] = await Promise.all([
    auth(),
    getUsersAction().catch(() => []),
  ]);
  return (
    <div className="space-y-6">
      <Container centered={false} className="items-stretch">
        <h1 className="text-2xl font-bold text-main">Users</h1>
        <p className="text-medium">
          Manage Media Panel accounts, roles, status, local passwords, Google
          links, and verified mobile numbers.
        </p>
      </Container>
      <Container centered={false} className="items-stretch">
        <h2 className="font-bold text-main">Create user</h2>
        <UserForm />
      </Container>
      <AdminTable title={`Existing users (${users.length})`}>
        {(users as AppUser[]).map(user =>
          <div key={user.id} className={clsx(
            'contents [&>*]:border-b [&>*]:border-gray-200',
            'dark:[&>*]:border-gray-800 [&>*]:py-3',
          )}>
            <div className="min-w-0">
              <div className="font-medium text-main truncate">{user.name}</div>
              <div className="text-sm text-dim truncate">{user.email}</div>
              {user.username &&
                <div className="text-sm text-dim truncate">@{user.username}</div>}
            </div>
            <UserForm user={user} />
            <form action={deleteUserAction} className="self-start">
              <input type="hidden" name="id" value={user.id} />
              <SubmitButtonWithStatus
                disabled={session?.user?.id === user.id}
                confirmText={`Delete ${user.email}?`}
                styleAs="link"
              >
                Delete
              </SubmitButtonWithStatus>
            </form>
          </div>)}
      </AdminTable>
    </div>
  );
}

function UserForm({
  user,
}: {
  user?: AppUser
}) {
  return (
    <form action={saveUserAction} className={clsx(
      'grid gap-2',
      user ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
    )}>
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
      <select name="role" defaultValue={user?.role ?? 'user'} className="w-full">
        <option value="user">User</option>
        <option value="admin">Admin</option>
        <option value="superadmin">Super admin</option>
      </select>
      <select name="status" defaultValue={user?.status ?? 'active'} className="w-full">
        <option value="active">Active</option>
        <option value="disabled">Disabled</option>
      </select>
      <input
        name="password"
        placeholder={user ? 'New password' : 'Password'}
        type="password"
        className="w-full"
        required={!user}
      />
      <SubmitButtonWithStatus className="justify-center">
        {user ? 'Save' : 'Create'}
      </SubmitButtonWithStatus>
    </form>
  );
}
