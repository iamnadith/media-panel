'use client';

import Container from '@/components/Container';
import ErrorNote from '@/components/ErrorNote';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import LinkWithStatus from '@/components/LinkWithStatus';
import { clsx } from 'clsx/lite';
import { useActionState, useState } from 'react';
import {
  confirmPasswordResetAction,
  requestPasswordResetAction,
  signUpAction,
  verifyEmailAction,
} from './actions';

export function SignUpForm() {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [response, action] = useActionState(signUpAction, undefined);
  return (
    <AuthContainer title="Create account">
      <form action={action} className="w-full space-y-5">
        {response && <ErrorNote>{response}</ErrorNote>}
        <FieldsetWithStatus label="Name" value={name} onChange={setName} />
        <FieldsetWithStatus label="Username" value={username} onChange={setUsername} />
        <FieldsetWithStatus label="Email" type="email" value={email} onChange={setEmail} />
        <FieldsetWithStatus label="Password" type="password" value={password} onChange={setPassword} />
        <SubmitButtonWithStatus disabled={!name || !username || !email || !password}>
          Create account
        </SubmitButtonWithStatus>
      </form>
      <LinkWithStatus href="/sign-in" className="link text-sm">
        Already have an account? Sign in
      </LinkWithStatus>
    </AuthContainer>
  );
}

export function VerifyEmailForm({ initialEmail }: { initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [code, setCode] = useState('');
  const [response, action] = useActionState(verifyEmailAction, undefined);
  return (
    <AuthContainer title="Verify email">
      <form action={action} className="w-full space-y-5">
        {response && <ErrorNote>{response}</ErrorNote>}
        <FieldsetWithStatus label="Email" type="email" value={email} onChange={setEmail} />
        <FieldsetWithStatus label="Code" value={code} onChange={setCode} />
        <SubmitButtonWithStatus disabled={!email || code.length < 6}>
          Verify account
        </SubmitButtonWithStatus>
      </form>
      <LinkWithStatus href="/sign-in" className="link text-sm">
        Back to sign in
      </LinkWithStatus>
    </AuthContainer>
  );
}

export function PasswordResetForm({
  initialEmail,
  codeSent,
}: {
  initialEmail?: string
  codeSent?: boolean
}) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [requestResponse, requestAction] =
    useActionState(requestPasswordResetAction, undefined);
  const [confirmResponse, confirmAction] =
    useActionState(confirmPasswordResetAction, undefined);
  return (
    <AuthContainer title="Reset password">
      {!codeSent
        ? <form action={requestAction} className="w-full space-y-5">
          {requestResponse && <ErrorNote>{requestResponse}</ErrorNote>}
          <FieldsetWithStatus label="Email" type="email" value={email} onChange={setEmail} />
          <SubmitButtonWithStatus disabled={!email}>
            Send reset code
          </SubmitButtonWithStatus>
        </form>
        : <form action={confirmAction} className="w-full space-y-5">
          {confirmResponse && <ErrorNote>{confirmResponse}</ErrorNote>}
          <FieldsetWithStatus label="Email" type="email" value={email} onChange={setEmail} />
          <FieldsetWithStatus label="Code" value={code} onChange={setCode} />
          <FieldsetWithStatus label="Password" type="password" value={password} onChange={setPassword} />
          <SubmitButtonWithStatus disabled={!email || code.length < 6 || !password}>
            Reset password
          </SubmitButtonWithStatus>
        </form>}
      <LinkWithStatus href="/sign-in" className="link text-sm">
        Back to sign in
      </LinkWithStatus>
    </AuthContainer>
  );
}

function AuthContainer({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <Container
      className={clsx(
        'w-[calc(100vw-1.5rem)] sm:w-[min(380px,90vw)]',
        'px-6 py-5',
      )}
    >
      <h1 className="self-start text-2xl text-main">
        {title}
      </h1>
      {children}
    </Container>
  );
}
