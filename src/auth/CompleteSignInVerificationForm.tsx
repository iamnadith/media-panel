'use client';

import Container from '@/components/Container';
import ErrorNote from '@/components/ErrorNote';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import { useActionState, useState } from 'react';
import {
  completePendingSignInVerificationAction,
  signOutAction,
} from './actions';
import {
  KEY_2FA_CODE_SENT,
  KEY_CREDENTIALS_SUCCESS,
  parseTwoFactorResponse,
  type TwoFactorMethod,
} from '.';
import { clsx } from 'clsx/lite';

export default function CompleteSignInVerificationForm({
  defaultMethod,
  availableMethods,
}: {
  defaultMethod: TwoFactorMethod
  availableMethods: TwoFactorMethod[]
}) {
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [selectedTwoFactorMethod, setSelectedTwoFactorMethod] =
    useState<TwoFactorMethod>();
  const [response, action] = useActionState(
    completePendingSignInVerificationAction,
    undefined,
  );

  const twoFactorState = parseTwoFactorResponse(response);
  const twoFactorMethod = selectedTwoFactorMethod ??
    twoFactorState?.preferred ??
    defaultMethod;
  const methodOptions = (
    twoFactorState?.available ?? availableMethods
  ).map(method => ({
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
      )}
    >
      <form action={action} className="w-full space-y-5">
        {response && response !== KEY_CREDENTIALS_SUCCESS && !twoFactorState &&
          <ErrorNote>{response}</ErrorNote>}
        {twoFactorState &&
          <ErrorNote>
            {twoFactorState.state === KEY_2FA_CODE_SENT
              ? 'Enter the verification code that was sent to you.'
              : 'Choose a verification method to continue.'}
          </ErrorNote>}
        <FieldsetWithStatus
          id="twoFactorCode"
          label="Verification code"
          value={twoFactorCode}
          onChange={setTwoFactorCode}
        />
        <FieldsetWithStatus
          id="twoFactorMethod"
          label="Verification method"
          value={twoFactorMethod}
          onChange={value =>
            setSelectedTwoFactorMethod(value as TwoFactorMethod)}
          selectOptions={methodOptions}
        />
        <SubmitButtonWithStatus>
          {twoFactorCode.length < 6 && twoFactorMethod !== 'authenticator'
            ? twoFactorMethod === 'sms' ? 'Send SMS code' : 'Send email code'
            : 'Verify and continue'}
        </SubmitButtonWithStatus>
      </form>
      <form action={signOutAction} className="w-full">
        <SubmitButtonWithStatus styleAs="link" className="w-full justify-center">
          Sign out
        </SubmitButtonWithStatus>
      </form>
    </Container>
  );
}
