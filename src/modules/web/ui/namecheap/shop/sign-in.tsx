import { useState } from 'react';
import {
  accountsOf,
  checkCode,
  createAccount,
  sendCode,
  setPassword as changePassword,
  signIn,
  switchAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { hasAccount, isEmail, mailProblem, PASSWORD_NOTE, userName } from '../../shared/sign-in';
import { SERVICE } from '../engine/state';
import { Button, Field, Input, Notice } from '../kit';
import type { Go } from './frame';

function Password({
  label = 'Password',
  value,
  onChange,
  fresh
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  fresh?: boolean;
}): React.JSX.Element {
  return (
    <Field label={label} hint={PASSWORD_NOTE}>
      {(id) => (
        <Input
          id={id}
          type='password'
          value={value}
          autoComplete={fresh ? 'new-password' : 'current-password'}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export function SignIn({ go, onDone }: { go: Go; onDone: () => void }): React.JSX.Element {
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const known = accountsOf(SERVICE).find((a) => a.email?.toLowerCase() === email.trim().toLowerCase());

  const forgot = (): void => {
    const problem = known ? mailProblem(email) : 'We don’t recognise this account. Create one instead.';
    setError(problem);
    if (problem) return;
    sendCode(SERVICE, { label: 'Namecheap', channel: 'email', digits: 6 });
    setPassword('');
    setCode('');
  };
  const submit = async (): Promise<void> => {
    setError(null);
    if (code !== null && known) {
      if (password.length < 8) return setError('Your new password needs at least 8 characters.');
      const answer = checkCode(SERVICE, code);
      if (answer !== 'ok')
        return setError(
          answer === 'wrong' ? 'This code is not correct.' : 'This code has expired. Request a new one.'
        );
      await changePassword(known.id, password);
      switchAccount(known.id);
      return onDone();
    }
    setBusy(true);
    const result = await signIn(SERVICE, email.trim(), password);
    setBusy(false);
    if (result.ok) return onDone();
    setError(
      result.error === 'password'
        ? 'The username or password you entered is incorrect. Please try again.'
        : 'We don’t recognise this account. Create one instead.'
    );
  };
  return (
    <form
      className='mx-auto grid max-w-sm gap-5 px-5 py-12'
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h1 className='text-3xl font-light text-(--muted)'>
        {code === null ? 'Log in to your account' : 'Reset your password'}
      </h1>
      {error && <Notice kind='error'>{error}</Notice>}
      <Field label='Email'>
        {(id) => (
          <Input
            id={id}
            type='email'
            autoComplete='username'
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      {code !== null && (
        <Field label='Code from your email'>
          {(id) => (
            <Input
              id={id}
              inputMode='numeric'
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Field>
      )}
      <Password
        label={code === null ? 'Password' : 'New password'}
        value={password}
        onChange={setPassword}
        fresh={code !== null}
      />
      <Button
        type='submit'
        look='orange'
        className='h-11'
        busy={busy}
        disabled={!password || !email || (code !== null && code.length < 6)}
      >
        {code === null ? 'Sign in and continue' : 'Save and sign in'}
      </Button>
      {code === null && (
        <button
          type='button'
          className='text-left text-sm font-bold text-(--teal-ink) hover:underline'
          onClick={forgot}
        >
          Forgot your username or password?
        </button>
      )}
      <p className='text-sm'>
        New to Namecheap?{' '}
        <button
          type='button'
          className='font-bold text-(--teal-ink) hover:underline'
          onClick={() => go('/myaccount/signup/')}
        >
          Sign up
        </button>
      </p>
    </form>
  );
}

export function SignUp({ go, onDone }: { go: Go; onDone: () => void }): React.JSX.Element {
  const me = playerEmail();
  const [name, setName] = useState(me?.name ?? '');
  const [email, setEmail] = useState(me?.email ?? '');
  const [user, setUser] = useState(() => userName(me?.email ?? '').replaceAll('-', ''));
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    if (code === null) {
      const problem =
        !name.trim() || !user
          ? 'Fill in your name and a username.'
          : password.length < 8
            ? 'Your password needs at least 8 characters.'
            : !isEmail(email)
              ? 'Enter a valid email address.'
              : hasAccount(SERVICE, email)
                ? 'There is already an account with this email address. Sign in instead.'
                : mailProblem(email);
      setError(problem);
      if (problem) return;
      sendCode(SERVICE, { label: 'Namecheap', channel: 'email', digits: 6 });
      return setCode('');
    }
    const answer = checkCode(SERVICE, code);
    if (answer !== 'ok')
      return setError(
        answer === 'wrong' ? 'This code is not correct.' : 'This code has expired. Request a new one.'
      );
    setBusy(true);
    await createAccount({
      service: SERVICE,
      displayName: name.trim(),
      email: email.trim(),
      username: user,
      password,
      via: 'password'
    });
    onDone();
  };
  return (
    <form
      className='mx-auto grid max-w-md gap-5 px-5 py-12'
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h1 className='text-3xl font-light text-(--muted)'>
        {code === null ? 'Create an account' : 'Confirm your email'}
      </h1>
      {error && <Notice kind='error'>{error}</Notice>}
      {code === null ? (
        <>
          <Field label='Username'>
            {(id) => (
              <Input
                id={id}
                value={user}
                maxLength={20}
                onChange={(e) => setUser(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ''))}
              />
            )}
          </Field>
          <Password value={password} onChange={setPassword} fresh />
          <Field label='Name'>
            {(id) => (
              <Input id={id} autoComplete='name' value={name} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <Field label='Email address'>
            {(id) => (
              <Input
                id={id}
                type='email'
                autoComplete='email'
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
        </>
      ) : (
        <Field label={`We sent a code to ${email}`}>
          {(id) => (
            <Input
              id={id}
              autoFocus
              inputMode='numeric'
              autoComplete='one-time-code'
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Field>
      )}
      <Button
        type='submit'
        look='orange'
        className='h-11'
        busy={busy}
        disabled={code !== null && code.length < 6}
      >
        {code === null ? 'Create account and continue' : 'Confirm'}
      </Button>
      {code !== null ? (
        <button
          type='button'
          className='text-left text-sm font-bold text-(--teal-ink) hover:underline'
          onClick={() => {
            setCode(null);
            setError(null);
          }}
        >
          Change the address or send a new code
        </button>
      ) : (
        <p className='text-sm'>
          Already have an account?{' '}
          <button
            type='button'
            className='font-bold text-(--teal-ink) hover:underline'
            onClick={() => go('/myaccount/login/')}
          >
            Sign in
          </button>
        </p>
      )}
    </form>
  );
}
