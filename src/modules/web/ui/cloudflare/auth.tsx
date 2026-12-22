import { useState } from 'react';
import cn from 'clsx';
import { playerEmail } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { checkCode, createAccount, sendCode, signIn } from '@/world/accounts';
import { hasAccount, isEmail, mailProblem, PASSWORD_NOTE, userName, useSignIn } from '../shared/sign-in';
import { SERVICE } from './engine/state';
import { Button, Field, focus, Input, Note, useTheme } from './kit';
import type { Go } from './shell';

export function Auth({
  mode,
  go,
  onDone,
  next
}: {
  mode: 'login' | 'sign-up';
  go: Go;
  onDone: () => void;
  next: string;
}): React.JSX.Element {
  const theme = useTheme();
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const auth = useSignIn({ service: SERVICE, label: 'Cloudflare', onDone });
  const fresh = mode === 'sign-up';

  const submit = async (): Promise<void> => {
    auth.setError(null);
    if (!fresh) {
      setBusy(true);
      const result = await signIn(SERVICE, email, password);
      setBusy(false);
      if (result.ok) return onDone();
      return auth.setError(
        'Incorrect email or password. If you signed up with Google, continue with Google.'
      );
    }
    if (code === null) {
      const problem = !isEmail(email)
        ? 'Enter a valid email address.'
        : !/^(?=.*\d)(?=.*[^\w\s]).{8,}$/.test(password)
          ? 'Use at least 8 characters with 1 number and 1 special character.'
          : hasAccount(SERVICE, email)
            ? 'An account with this email already exists.'
            : mailProblem(email);
      if (problem) return auth.setError(problem);
      sendCode(SERVICE, { label: 'Cloudflare', channel: 'email', digits: 6 });
      return setCode('');
    }
    const answer = checkCode(SERVICE, code);
    if (answer !== 'ok')
      return auth.setError(answer === 'wrong' ? 'This code is not correct.' : 'This code has expired.');
    setBusy(true);
    await createAccount({
      service: SERVICE,
      displayName: playerEmail()?.name ?? userName(email),
      email: email.trim(),
      username: userName(email),
      password,
      via: 'password'
    });
    onDone();
  };
  const other = fresh ? '/login' : '/sign-up';
  return (
    <div
      data-page-title={`${fresh ? 'Sign up' : 'Log in'} | Cloudflare`}
      className={cn(theme, '@container h-full overflow-y-auto bg-(--page) text-sm')}
    >
      <main className='mx-auto w-full max-w-[420px] px-5 py-12'>
        <BrandLogo brand='cloudflare' size={52} />
        <h1 className='mt-6 mb-6 text-[28px] font-semibold tracking-[-0.03em]'>
          {code !== null ? 'Verify your email' : fresh ? 'Create your account' : 'Log in to Cloudflare'}
        </h1>
        {code === null && (
          <>
            <Button className='h-10 w-full' busy={auth.busy === 'google'} onClick={() => void auth.google()}>
              <BrandLogo brand='google' size={17} /> {fresh ? 'Sign up' : 'Log in'} with Google
            </Button>
            <Button className='mt-3 h-10 w-full' onClick={() => void auth.github()}>
              <BrandLogo brand='github' size={17} mono /> {fresh ? 'Sign up' : 'Log in'} with GitHub
            </Button>
            <p className='my-5 flex items-center gap-3 text-(--muted)'>
              <span className='h-px flex-1 bg-(--line)' /> or <span className='h-px flex-1 bg-(--line)' />
            </p>
          </>
        )}
        <form
          className='grid gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {code === null ? (
            <>
              <Field label='Email'>
                {(id) => (
                  <Input
                    id={id}
                    type='email'
                    autoComplete='email'
                    className='h-10'
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
              <Field label='Password' hint={PASSWORD_NOTE}>
                {(id) => (
                  <Input
                    id={id}
                    type='password'
                    className='h-10'
                    autoComplete={fresh ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                )}
              </Field>
            </>
          ) : (
            <Field label={`Code sent to ${email}`}>
              {(id) => (
                <Input
                  id={id}
                  autoFocus
                  inputMode='numeric'
                  autoComplete='one-time-code'
                  maxLength={6}
                  className='h-10'
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              )}
            </Field>
          )}
          {auth.error && <Note kind='error'>{auth.error}</Note>}
          <Button
            type='submit'
            look='primary'
            className='h-10'
            busy={busy}
            disabled={code === null ? !email || !password : code.length < 6}
          >
            {code !== null ? 'Verify' : fresh ? 'Sign up' : 'Log in'}
          </Button>
        </form>
        <p className='mt-6 text-(--muted)'>
          {fresh ? 'Already have an account?' : 'New to Cloudflare?'}{' '}
          <button
            type='button'
            className={cn(focus, 'text-(--blue-ink) hover:underline')}
            onClick={() => go(`${other}${next ? `?next=${encodeURIComponent(next)}` : ''}`)}
          >
            {fresh ? 'Log in' : 'Sign up'}
          </button>
        </p>
      </main>
    </div>
  );
}
