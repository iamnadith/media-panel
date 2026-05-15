'use client';

import Container from '@/components/Container';
import ErrorNote from '@/components/ErrorNote';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import LoaderButton from '@/components/primitives/LoaderButton';
import { clsx } from 'clsx/lite';
import { useActionState, useRef, useState, useTransition } from 'react';
import type { AppUser } from './users';
import {
  confirmTotpSetupAction,
  disableTotpAction,
  removeMobileAction,
  requestMobileVerificationAction,
  saveProfileAction,
  linkGoogleAccountAction,
  setTwoFactorAction,
  startTotpSetupAction,
  verifyMobileAction,
} from './actions';
import UserAvatar from '@/components/UserAvatar';

const readFileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string'
    ? resolve(reader.result)
    : reject(new Error('Unable to read file'));
  reader.onerror = () => reject(new Error('Unable to read file'));
  reader.readAsDataURL(file);
});

export default function ProfileClient({ user }: { user: AppUser }) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [username, setUsername] = useState(user.username ?? '');
  const [profileImageUrl, setProfileImageUrl] =
    useState(user.profileImageUrl ?? '');
  const [password, setPassword] = useState('');
  const [mobileNumber, setMobileNumber] = useState(user.mobileNumber ?? '');
  const [mobileCode, setMobileCode] = useState('');
  const [isEditingMobile, setIsEditingMobile] = useState(!user.mobileVerified);
  const [totpCode, setTotpCode] = useState('');
  const [totpSetup, setTotpSetup] = useState<{
    secret: string
    uri: string
  }>();
  const [isPending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const [profileResponse, profileAction] =
    useActionState(saveProfileAction, undefined);
  const [mobileRequestResponse, mobileRequestAction] =
    useActionState(requestMobileVerificationAction, undefined);
  const [mobileVerifyResponse, mobileVerifyAction] =
    useActionState(verifyMobileAction, undefined);
  const [totpResponse, totpAction] =
    useActionState(confirmTotpSetupAction, undefined);

  const showError = (response?: string) =>
    response && response !== 'SAVED' && !response.startsWith('SENT:');
  const showMobileSetup =
    !user.mobileVerified ||
    isEditingMobile ||
    mobileNumber !== (user.mobileNumber ?? '');
  const showTotpSetup = !user.totpEnabled || Boolean(totpSetup);

  return (
    <div className="space-y-6">
      <Container centered={false} className="items-stretch">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <button
            type="button"
            className={clsx(
              'size-24 overflow-hidden rounded-full p-0',
            )}
            onClick={() => fileRef.current?.click()}
            title="Upload avatar"
          >
            <UserAvatar
              name={name}
              email={email}
              profileImageUrl={profileImageUrl || undefined}
              sizeClass="size-24"
              textClassName="text-2xl"
              showInitialsFallback
            />
          </button>
          <div className="min-w-0 grow">
            <h1 className="text-2xl font-bold text-main">Profile</h1>
            <p className="truncate text-medium">{email}</p>
            <p className="text-sm text-dim">
              {user.role} · {user.status} · {user.emailVerified ? 'email verified' : 'email not verified'}
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <LoaderButton onClick={() => fileRef.current?.click()}>
                {profileImageUrl ? 'Change profile image' : 'Add profile image'}
              </LoaderButton>
              {profileImageUrl &&
                <LoaderButton onClick={() => setProfileImageUrl('')}>
                  Remove profile image
                </LoaderButton>}
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async event => {
              const file = event.target.files?.[0];
              if (file) { setProfileImageUrl(await readFileAsDataUrl(file)); }
            }}
          />
        </div>
      </Container>

      <Container centered={false} className="items-stretch">
        <h2 className="font-bold text-main">Google account</h2>
        <p className="text-medium">
          {user.googleLinked
            ? 'Google account linked. Signing in with Google keeps your profile image in sync.'
            : 'Link your Google account to sign in with Google and sync your Google profile image.'}
        </p>
        <div className="flex flex-wrap gap-3">
          <form action={linkGoogleAccountAction}>
            <SubmitButtonWithStatus>
              {user.googleLinked ? 'Refresh from Google' : 'Link Google account'}
            </SubmitButtonWithStatus>
          </form>
        </div>
      </Container>

      <Container centered={false} className="items-stretch">
        <h2 className="font-bold text-main">Account details</h2>
        <form action={profileAction} className="grid gap-4 sm:grid-cols-2">
          {showError(profileResponse) && <ErrorNote>{profileResponse}</ErrorNote>}
          <FieldsetWithStatus label="Name" value={name} onChange={setName} />
          <FieldsetWithStatus label="Email" type="email" value={email} onChange={setEmail} />
          <FieldsetWithStatus label="Username" value={username} onChange={setUsername} />
          <FieldsetWithStatus id="password" label="New password" type="password" value={password} onChange={setPassword} />
          <input type="hidden" name="profileImageUrl" value={profileImageUrl} />
          <SubmitButtonWithStatus className="sm:col-span-2">
            Save profile
          </SubmitButtonWithStatus>
        </form>
      </Container>

      <Container centered={false} className="items-stretch">
        <h2 className="font-bold text-main">Mobile verification</h2>
        {user.mobileVerified && !showMobileSetup
          ? <div className="space-y-3">
            <p className="text-medium">
              Verified mobile: {user.mobileNumber}
            </p>
            <div className="flex gap-3">
              <LoaderButton onClick={() => setIsEditingMobile(true)}>
                Change mobile
              </LoaderButton>
              <form action={removeMobileAction}>
                <SubmitButtonWithStatus styleAs="link">
                  Remove verified mobile
                </SubmitButtonWithStatus>
              </form>
            </div>
          </div>
          : <div className="space-y-4">
            <p className="text-medium">
              Add a Sri Lankan mobile number for SMS verification codes.
            </p>
            <form action={mobileRequestAction} className="flex flex-col gap-4 sm:flex-row">
              {showError(mobileRequestResponse) && <ErrorNote>{mobileRequestResponse}</ErrorNote>}
              <FieldsetWithStatus id="mobileNumber" label="Mobile number" value={mobileNumber} onChange={setMobileNumber} />
              <SubmitButtonWithStatus>Send SMS code</SubmitButtonWithStatus>
            </form>
            <form action={mobileVerifyAction} className="flex flex-col gap-4 sm:flex-row">
              {showError(mobileVerifyResponse) && <ErrorNote>{mobileVerifyResponse}</ErrorNote>}
              <input type="hidden" name="mobileNumber" value={mobileNumber} />
              <FieldsetWithStatus label="Code" value={mobileCode} onChange={setMobileCode} />
              <SubmitButtonWithStatus disabled={mobileCode.length < 6}>
                Verify mobile
              </SubmitButtonWithStatus>
            </form>
          </div>}
      </Container>

      <Container centered={false} className="items-stretch">
        <h2 className="font-bold text-main">Two-factor authentication</h2>
        <p className="text-medium">
          Require an authenticator code or SMS code when signing in.
        </p>
        <div className="flex flex-wrap gap-3">
          <form action={setTwoFactorAction}>
            <input type="hidden" name="enabled" value={user.twoFactorEnabled ? 'false' : 'true'} />
            <SubmitButtonWithStatus>
              {user.twoFactorEnabled ? 'Disable 2FA' : 'Enable 2FA'}
            </SubmitButtonWithStatus>
          </form>
          {user.totpEnabled &&
            <form action={disableTotpAction}>
              <SubmitButtonWithStatus styleAs="link">
                Remove authenticator
              </SubmitButtonWithStatus>
            </form>}
        </div>
        <div className="rounded-lg border border-medium p-4 space-y-4">
          <div>
            <div className="font-medium text-main">Authenticator app</div>
            <div className="text-sm text-dim">
              {user.totpEnabled ? 'Enabled' : 'Not enabled'}
            </div>
          </div>
          {showTotpSetup && <LoaderButton
              isLoading={isPending}
              onClick={() => startTransition(async () => {
                setTotpSetup(await startTotpSetupAction());
                setTotpCode('');
              })}
            >
              {user.totpEnabled ? 'Regenerate setup QR' : 'Generate setup QR'}
            </LoaderButton>}
          {showTotpSetup && totpSetup && <div className="grid gap-4 md:grid-cols-[220px_1fr]">
            <div className="rounded-2xl bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt="Authenticator QR code"
                src={`https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(totpSetup.uri)}`}
                className="aspect-square w-full object-contain"
              />
            </div>
            <form action={totpAction} className="space-y-4">
              {showError(totpResponse) && <ErrorNote>{totpResponse}</ErrorNote>}
              <div className="break-all rounded-lg bg-dim p-3 font-mono text-sm">
                {totpSetup.secret}
              </div>
              <FieldsetWithStatus id="code" label="Authenticator code" value={totpCode} onChange={setTotpCode} />
              <SubmitButtonWithStatus disabled={totpCode.length < 6}>
                Enable authenticator
              </SubmitButtonWithStatus>
            </form>
          </div>}
        </div>
      </Container>
    </div>
  );
}
