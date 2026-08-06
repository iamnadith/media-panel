import NavClient from './NavClient';
import { NAV_CAPTION, NAV_TITLE } from './config';
import { auth } from '@/auth/server';
import { findUserByEmail, findUserById } from '@/auth/users';

export default async function Nav() {
  const session = await auth().catch(() => null);
  const user = session?.user?.id && session.user.id !== 'env-admin'
    ? await findUserById(session.user.id).catch(() => undefined)
    : session?.user?.email
      ? await findUserByEmail(session.user.email)
        .then(row => row ? findUserById(row.id) : undefined)
        .catch(() => undefined)
      : undefined;
  return <NavClient
    navTitle={NAV_TITLE}
    navCaption={NAV_CAPTION}
    animate
    user={user
      ? {
        name: user.name,
        email: user.email,
        profileImageUrl: user.profileImageUrl,
      }
      : session?.user
        ? {
            name: session.user.name ?? 'Admin',
            email: session.user.email ?? undefined,
            profileImageUrl: session.user.image ?? undefined,
          }
        : undefined}
  />; 
}
