'use client';

import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import Container from '@/components/Container';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import {
  useActionState,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  getAuthAction,
  signInAction,
  signInWithGoogleAction,
} from './actions';
import ErrorNote from '@/components/ErrorNote';
import {
  KEY_CALLBACK_URL,
  KEY_2FA_CODE_SENT,
  KEY_CREDENTIALS_SIGN_IN_ERROR,
  KEY_CREDENTIALS_SUCCESS,
  parseTwoFactorResponse,
  type TwoFactorMethod,
} from '.';
import { useSearchParams } from 'next/navigation';
import { useAppState } from '@/app/AppState';
import { clsx } from 'clsx/lite';
import { PATH_ROOT } from '@/app/path';
import IconLock from '@/components/icons/IconLock';
import { useAppText } from '@/i18n/state/client';
import LinkWithStatus from '@/components/LinkWithStatus';

export default function SignInForm({
  includeTitle = true,
  shouldRedirect = true,
  className,
}: {
  includeTitle?: boolean
  shouldRedirect?: boolean
  className?: string
}) {
  const params = useSearchParams();

  const { setUserEmail } = useAppState();

  const appText = useAppText();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [selectedTwoFactorMethod, setSelectedTwoFactorMethod] =
    useState<TwoFactorMethod>();
  const [response, action] = useActionState(signInAction, undefined);

  const emailRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timeout = setTimeout(() => emailRef.current?.focus(), 100);
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (response === KEY_CREDENTIALS_SUCCESS) {
      setUserEmail?.(email);
    }
  }, [setUserEmail, response, email]);

  const twoFactorState = parseTwoFactorResponse(response);
  const twoFactorMethod = selectedTwoFactorMethod ??
    twoFactorState?.preferred ??
    'email';

  useEffect(() => {
    return () => {
      // Capture user email before unmounting
      getAuthAction().then(auth =>
        setUserEmail?.(auth?.user?.email ?? undefined));
    };
  }, [setUserEmail]);

  const isFormValid =
    email.length > 0 &&
    password.length > 0 &&
    (
      !twoFactorState ||
      twoFactorCode.length >= 6 ||
      twoFactorMethod === 'sms' ||
      twoFactorMethod === 'email'
    );
  const needsTwoFactor = Boolean(twoFactorState);
  const methodOptions = (twoFactorState?.available ?? ['email']).map(method => ({
    value: method,
    label: method === 'authenticator'
      ? 'Authenticator app'
      : method === 'sms' ? 'Mobile (SMS)' : 'Email',
  }));

  return (
    <Container
      className={clsx(
        'w-[calc(100vw-1.5rem)] sm:w-[min(360px,90vw)]',
        'px-6 py-5',
        className,
      )}
    >
      {includeTitle &&
        <h1 className={clsx(
          'flex gap-3 items-center justify-center',
          'self-start text-2xl',
          'mb-6',
        )}>
          <IconLock className="text-main translate-y-[0.5px]" />
          <span className="text-main">
            {appText.auth.signIn}
          </span>
        </h1>}
      <form action={action} className="w-full">
        <div className="space-y-5 w-full -translate-y-0.5">
          {response === KEY_CREDENTIALS_SIGN_IN_ERROR &&
            <ErrorNote>
              {appText.auth.invalidEmailPassword}
            </ErrorNote>}
          {needsTwoFactor &&
            <ErrorNote>
              {twoFactorState?.state === KEY_2FA_CODE_SENT
                ? 'Enter the verification code that was sent to you.'
                : 'Enter your verification code, or request one by email/SMS.'}
            </ErrorNote>}
          <div className="space-y-4 w-full">
            <FieldsetWithStatus
              id="email"
              inputRef={emailRef}
              label="Email or username"
              value={email}
              onChange={setEmail}
            />
            <FieldsetWithStatus
              id="password"
              label={appText.auth.password}
              type="password"
              value={password}
              onChange={setPassword}
            />
            {needsTwoFactor && <>
              <FieldsetWithStatus
                id="twoFactorCode"
                label="2FA code"
                value={twoFactorCode}
                onChange={value => setTwoFactorCode(
                  value.replace(/\D/g, '').slice(0, 6),
                )}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
              />
              <FieldsetWithStatus
                id="twoFactorMethod"
                label="2FA method"
                value={twoFactorMethod}
                onChange={value => {
                  setSelectedTwoFactorMethod(value as TwoFactorMethod);
                  setTwoFactorCode('');
                }}
                selectOptions={methodOptions}
              />
            </>}
            {shouldRedirect &&
              <input
                type="hidden"
                name={KEY_CALLBACK_URL}
                value={params.get(KEY_CALLBACK_URL)?.startsWith('/') &&
                  !params.get(KEY_CALLBACK_URL)?.startsWith('//')
                  ? params.get(KEY_CALLBACK_URL)!
                  : PATH_ROOT}
              />}
          </div>
          <SubmitButtonWithStatus disabled={!isFormValid}>
            {needsTwoFactor && twoFactorCode.length < 6 && twoFactorMethod !== 'authenticator'
              ? twoFactorMethod === 'sms' ? 'Send SMS code' : 'Send email code'
              : appText.auth.signIn}
          </SubmitButtonWithStatus>
        </div>
      </form>
      <form action={signInWithGoogleAction} className="w-full">
        <SubmitButtonWithStatus className="w-full justify-center">
          Continue with Google
        </SubmitButtonWithStatus>
      </form>
      <div className="flex w-full justify-between gap-3 text-sm">
        <LinkWithStatus href="/sign-up" className="link">
          Create account
        </LinkWithStatus>
        <LinkWithStatus href="/password-reset" className="link">
          Forgot password?
        </LinkWithStatus>
      </div>
    </Container>
  );
}
