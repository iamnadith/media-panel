import { getCurrentUserAction } from '@/auth/actions';
import ProfileClient from '@/auth/ProfileClient';
import Container from '@/components/Container';

export default async function ProfilePage() {
  const user = await getCurrentUserAction().catch(() => undefined);

  if (!user) {
    return (
      <Container centered={false} className="items-stretch">
        <h1 className="text-2xl font-bold text-main">Profile</h1>
        <p className="text-medium">
          Profile settings are available after signing in with a database user.
          The fallback environment admin can still manage the app, but does not
          have a stored profile, mobile verification, or 2FA settings.
        </p>
      </Container>
    );
  }

  return <ProfileClient user={user} />;
}
