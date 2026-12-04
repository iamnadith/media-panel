'use client';

import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import Container from '@/components/Container';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { preconnect } from 'react-dom';
import {
  signInAction,
  signInWithGoogleAction,
} from './actions';
import { useSWRConfig } from 'swr';
import { SWR_KEYS } from '@/swr';
import ErrorNote from '@/components/ErrorNote';
import Note from '@/components/Note';
import {
  KEY_CALLBACK_URL,
  KEY_2FA_CODE_SENT,
  KEY_2FA_CODE_AVAILABLE,
  KEY_CREDENTIALS_SIGN_IN_ERROR,
  KEY_CREDENTIALS_SUCCESS,
  parseTwoFactorResponse,
  type TwoFactorMethod,
} from '.';
import { useSearchParams } from 'next/navigation';
import { getAuthCallbackPath } from './redirects';
import { useAppState } from '@/app/AppState';
import { clsx } from 'clsx/lite';
import { PATH_ROOT } from '@/app/path';
import IconMedia from '@/components/icons/IconMedia';
import AuthHeading from './AuthHeading';
import AuthCodeField from './AuthCodeField';
import AuthVerificationMethodPicker from './AuthVerificationMethodPicker';
import { useAppText } from '@/i18n/state/client';
import LinkWithStatus from '@/components/LinkWithStatus';
import { FiRefreshCw, FiShield } from 'react-icons/fi';
import { FcGoogle } from 'react-icons/fc';

const prepareGoogleSignInConnection = () => preconnect('https://accounts.google.com');

export default function SignInForm({
  includeTitle = true,
  shouldRedirect = true,
  googleSignInEnabled = false,
  newRegistrationsEnabled = true,
  className,
}: {
  includeTitle?: boolean
  shouldRedirect?: boolean
  googleSignInEnabled?: boolean
  newRegistrationsEnabled?: boolean
  className?: string
}) {
  const params = useSearchParams();
  const callbackPath = getAuthCallbackPath(params.get(KEY_CALLBACK_URL)) ?? PATH_ROOT;

  const { setUserEmail } = useAppState();
  const { mutate } = useSWRConfig();

  const appText = useAppText();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] =
    useState<ReturnType<typeof parseTwoFactorResponse>>();
  const [selectedTwoFactorMethod, setSelectedTwoFactorMethod] =
    useState<TwoFactorMethod>();
  const [response, action, isActionPending] = useActionState(signInAction, undefined);

  const emailRef = useRef<HTMLInputElement>(null);
  const twoFactorCodeRef = useRef<HTMLInputElement>(null);
  const resendRequestedRef = useRef(false);
  useEffect(() => {
    const timeout = setTimeout(() => emailRef.current?.focus(), 100);
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (response === KEY_CREDENTIALS_SUCCESS) {
      setUserEmail?.(email);
    }
  }, [setUserEmail, response, email]);

  useEffect(() => {
    // The app refreshes session state after a sign-in redirect. The embedded
    // upload form stays on its current route and must refresh it here.
    if (!shouldRedirect && response === KEY_CREDENTIALS_SUCCESS) {
      void mutate(SWR_KEYS.GET_AUTH).catch(() => undefined);
    }
  }, [mutate, response, shouldRedirect]);

  const latestTwoFactorChallenge = useMemo(
    () => parseTwoFactorResponse(response),
    [response],
  );
  const twoFactorState = latestTwoFactorChallenge ?? twoFactorChallenge;
  const twoFactorMethods = twoFactorState?.available ?? [];
  const twoFactorMethod = selectedTwoFactorMethod &&
    twoFactorMethods.includes(selectedTwoFactorMethod)
    ? selectedTwoFactorMethod
    : twoFactorState?.preferred ?? 'email';

  useEffect(() => {
    if (latestTwoFactorChallenge) {
      // Preserve the verification screen when a submitted code is invalid.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTwoFactorChallenge(latestTwoFactorChallenge);
    }
  }, [latestTwoFactorChallenge]);

  useEffect(() => {
    if (isActionPending || !resendRequestedRef.current) { return; }
    if (latestTwoFactorChallenge?.state === KEY_2FA_CODE_SENT) {
      // Clear an old code only after the replacement was actually sent.
      // A throttled or failed resend leaves the user's current code intact.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTwoFactorCode('');
    }
    resendRequestedRef.current = false;
  }, [isActionPending, latestTwoFactorChallenge]);

  const isFormValid =
    email.length > 0 && password.length > 0 &&
    (!twoFactorState || twoFactorCode.length === 6);
  const needsTwoFactor = Boolean(twoFactorState);
  const codeSent = twoFactorState?.state === KEY_2FA_CODE_SENT &&
    twoFactorState.preferred === twoFactorMethod;
  const codeAvailable = twoFactorState?.state === KEY_2FA_CODE_AVAILABLE &&
    twoFactorState.preferred === twoFactorMethod;
  const showCode = twoFactorMethod === 'authenticator' || codeSent || codeAvailable;
  const verificationInstruction = twoFactorMethod === 'sms'
    ? appText.auth.enterSmsCode
    : twoFactorMethod === 'email'
      ? appText.auth.enterEmailCode
      : appText.auth.enterAuthenticatorCode;
  const codeSentMessage = twoFactorMethod === 'sms'
    ? appText.auth.newSmsCodeSent
    : appText.auth.newEmailCodeSent;
  const signInError = latestTwoFactorChallenge?.error ?? (
    response && response !== KEY_CREDENTIALS_SUCCESS &&
    !latestTwoFactorChallenge
    ? response === KEY_CREDENTIALS_SIGN_IN_ERROR
      ? needsTwoFactor
        ? appText.auth.invalidVerificationCode
        : appText.auth.invalidEmailPassword
      : response
    : undefined
  );

  useEffect(() => {
    if (needsTwoFactor && showCode) {
      const timeout = setTimeout(
        () => twoFactorCodeRef.current?.focus(),
        100,
      );
      return () => clearTimeout(timeout);
    }
  }, [needsTwoFactor, showCode, twoFactorMethod]);

  return (
    <Container
      color={includeTitle ? 'auth' : 'gray-border'}
      className={clsx(
        'w-full max-w-sm',
        includeTitle
          ? 'auth-flow-card rounded-lg bg-content p-5 sm:p-6'
          : 'rounded-2xl bg-content px-6 py-7 shadow-lg sm:px-8',
        className,
      )}
    >
      {includeTitle &&
        <AuthHeading
          icon={needsTwoFactor
            ? <FiShield size={21} />
            : <IconMedia size={23} />}
          title={needsTwoFactor ? appText.auth.verifyTitle : appText.auth.signIn}
          description={needsTwoFactor && showCode
            ? verificationInstruction
            : undefined}
          action={!needsTwoFactor && newRegistrationsEnabled
            ? <LinkWithStatus
              href="/sign-up"
              className="font-medium text-main underline underline-offset-4"
            >
              {appText.auth.createAccount}
            </LinkWithStatus>
            : undefined}
        />}
      <form action={action} className="w-full">
        <div className={clsx(
          'space-y-5 w-full',
          includeTitle && 'mt-2',
        )}>
          {signInError && <ErrorNote>{signInError}</ErrorNote>}
          {needsTwoFactor && !includeTitle && showCode && !signInError &&
            <Note>
              {codeSent
                ? codeSentMessage
                : appText.auth.enterCurrentCode}
            </Note>}
          <div className="space-y-4 w-full">
            {needsTwoFactor
              ? <>
                <input type="hidden" name="email" value={email} />
                <input type="hidden" name="password" value={password} />
              </>
              : <>
                <FieldsetWithStatus
                  id="email"
                  inputRef={emailRef}
                  label={appText.auth.email}
                  autoComplete="username"
                  value={email}
                  onChange={setEmail}
                />
                <div>
                  <FieldsetWithStatus
                    id="password"
                    label={appText.auth.password}
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={setPassword}
                  />
                  {includeTitle &&
                    <div className="mt-1.5 text-right font-sans text-xs">
                      <LinkWithStatus
                        href="/password-reset"
                        className="text-medium underline underline-offset-4"
                      >
                        {appText.auth.forgotPassword}
                      </LinkWithStatus>
                    </div>}
                </div>
              </>}
            {shouldRedirect &&
              <input
                type="hidden"
                name={KEY_CALLBACK_URL}
                value={callbackPath}
              />}
          </div>
          {needsTwoFactor
            ? <AuthVerificationMethodPicker
              method={twoFactorMethod}
              availableMethods={twoFactorMethods}
              onChange={method => {
                setSelectedTwoFactorMethod(method);
                setTwoFactorCode('');
                  resendRequestedRef.current = false;
              }}
            >
              <div className="space-y-4">
                {showCode && <AuthCodeField
                  id="twoFactorCode"
                  label={appText.auth.verificationCode}
                  inputRef={twoFactorCodeRef}
                  value={twoFactorCode}
                  onChange={setTwoFactorCode}
                />}
                <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                  <SubmitButtonWithStatus
                    disabled={showCode && !isFormValid}
                    primary={!includeTitle}
                    className={includeTitle ? 'auth-flow-button w-full justify-center' : 'w-full justify-center rounded-lg'}
                  >
                    {showCode
                      ? appText.auth.verifyCode
                      : twoFactorMethod === 'sms' ? 'Send SMS code' : 'Send email code'}
                  </SubmitButtonWithStatus>
                  {showCode && twoFactorMethod !== 'authenticator' &&
                    <SubmitButtonWithStatus
                      name="intent"
                      value="resend-2fa"
                      icon={<FiRefreshCw size={15} />}
                      hideText="never"
                      onClick={() => { resendRequestedRef.current = true; }}
                      className="auth-flow-button w-full justify-center"
                    >
                      {appText.auth.resendCode}
                    </SubmitButtonWithStatus>}
                </div>
              </div>
            </AuthVerificationMethodPicker>
            : <SubmitButtonWithStatus
              disabled={!isFormValid}
              primary={!includeTitle}
              className={includeTitle ? 'auth-flow-button w-full justify-center' : 'w-full justify-center rounded-lg'}
            >
              {appText.auth.signIn}
            </SubmitButtonWithStatus>}
        </div>
      </form>
      {!needsTwoFactor && googleSignInEnabled && <>
        <div
          className="flex w-full items-center gap-3 text-xs uppercase text-dim"
        >
          <span className="h-px flex-1 bg-medium" />
          <span>{appText.auth.or}</span>
          <span className="h-px flex-1 bg-medium" />
        </div>
        <form action={signInWithGoogleAction} className="w-full">
          {shouldRedirect && <input
            type="hidden"
            name={KEY_CALLBACK_URL}
            value={callbackPath}
          />}
          <SubmitButtonWithStatus
            icon={<FcGoogle size={18} />}
            hideText="never"
            onFocus={prepareGoogleSignInConnection}
            onPointerEnter={prepareGoogleSignInConnection}
            className="auth-flow-button w-full justify-center"
          >
            {appText.auth.continueWithGoogle}
          </SubmitButtonWithStatus>
        </form>
      </>}
      {!needsTwoFactor && !includeTitle &&
        <div className={clsx(
          'flex w-full gap-3 text-sm',
          newRegistrationsEnabled ? 'justify-between' : 'justify-end',
        )}>
          {newRegistrationsEnabled &&
            <LinkWithStatus href="/sign-up" className="link">
              {appText.auth.createAccount}
            </LinkWithStatus>}
          <LinkWithStatus href="/password-reset" className="link">
            {appText.auth.forgotPassword}
          </LinkWithStatus>
        </div>}
    </Container>
  );
}
