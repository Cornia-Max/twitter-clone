import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Mail } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { continueWithGoogle, openUrl } from '@/os/api';
import { currentAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { confirmCode, createTeam, DOCS, enter, isEmail, mailCode, me, SERVICE } from '../engine/account';
import { Field, Input, LinkButton, Note, Outline, Primary } from './kit/controls';
import { Mark } from './kit/logo';
import { Panel } from './kit/panel';
import { css, useTheme } from './kit/theme';
import type { ReactNode } from 'react';

/** The page around a single card, for everything outside the console itself. */
export const Stage = ({ children }: { children: ReactNode }): React.JSX.Element => {
  const theme = useTheme();
  return (
    <div
      className={cn(theme, css.grid, '@container h-full overflow-y-auto font-sans')}
      style={{ backgroundColor: 'var(--page)' }}
    >
      <div className='grid min-h-full content-center justify-items-center gap-6 px-4 py-10'>
        <div className='flex items-center gap-3'>
          <Mark className='h-8' />
          <span className='font-mono text-xl font-bold'>Spheron AI</span>
        </div>
        <Panel className='w-full max-w-[420px] p-6 @md:p-8'>{children}</Panel>
      </div>
    </div>
  );
};

export function SignIn(): React.JSX.Element {
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'google' | 'email' | null>(null);
  const now = useNow(SECOND);

  const login = async (person: Parameters<typeof enter>[0]): Promise<void> => {
    const result = await enter(person);
    if (!result.ok) setError(result.message);
  };
  const google = async (): Promise<void> => {
    setError(null);
    setBusy('google');
    const person = await continueWithGoogle({ service: SERVICE, appName: 'Spheron AI' });
    if (person) await login({ ...person, via: 'google' });
    setBusy(null);
  };
  const github = async (): Promise<void> => {
    setError(null);
    const account = currentAccount('github');
    if (!account?.email) {
      setError('You are not signed in to GitHub in this browser. Sign in at github.com, then try again.');
      return;
    }
    await login({
      name: account.displayName,
      email: account.email,
      avatarUrl: account.avatarUrl,
      via: 'password'
    });
  };
  const send = (): void => {
    if (!isEmail(email)) return setError('Enter a valid email address.');
    const own = playerEmail()?.email;
    if (own && own.toLowerCase() !== email.trim().toLowerCase())
      return setError(`You cannot read mail at this address. Yours is ${own}.`);
    if (!own)
      return setError('You have no mailbox yet. Create a Google account first, or continue with Google.');
    setError(null);
    mailCode();
    setSentAt(now);
  };
  const confirm = async (): Promise<void> => {
    const problem = confirmCode(code.trim());
    if (problem) return setError(problem);
    setBusy('email');
    await login({ name: name.trim() || email.split('@')[0], email, via: 'password' });
    setBusy(null);
  };

  if (sentAt !== null) {
    const wait = Math.max(0, Math.ceil((sentAt + 30_000 - now) / 1000));
    return (
      <Stage>
        <form
          className='grid gap-5'
          onSubmit={(event) => {
            event.preventDefault();
            void confirm();
          }}
        >
          <LinkButton
            className='flex w-fit items-center gap-1.5 text-xs'
            onClick={() => {
              setSentAt(null);
              setError(null);
            }}
          >
            <ArrowLeft size={13} /> Use another method
          </LinkButton>
          <div>
            <h1 className='font-mono text-xl font-bold'>Check your email</h1>
            <p className='mt-2 text-[13px] leading-5 text-(--muted)'>
              We sent a 6-digit code to <span className='text-(--ink)'>{email}</span>. It works for 10
              minutes.
            </p>
          </div>
          <Field label='Verification code' error={error}>
            {(props) => (
              <Input
                {...props}
                value={code}
                inputMode='numeric'
                autoComplete='one-time-code'
                maxLength={6}
                autoFocus
                placeholder='000000'
                className='h-12 text-center font-mono text-xl tracking-[0.4em]'
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          <Primary type='submit' className='h-10' disabled={code.length < 6} busy={busy === 'email'}>
            Verify
          </Primary>
          <LinkButton
            className='text-xs disabled:cursor-default disabled:text-(--faint) disabled:no-underline'
            disabled={wait > 0}
            onClick={send}
          >
            {wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
          </LinkButton>
        </form>
      </Stage>
    );
  }
  return (
    <Stage>
      <div className='grid gap-5'>
        <div>
          <h1 className='font-mono text-xl font-bold'>Sign in to Spheron AI</h1>
          <p className='mt-2 text-[13px] leading-5 text-(--muted)'>
            Rent GPUs by the second. New here? Your account is created the first time you sign in.
          </p>
        </div>
        <div className='grid gap-2.5'>
          <Outline
            className='h-10 text-[13px]'
            busy={busy === 'google'}
            icon={<BrandLogo brand='google' size={16} />}
            onClick={() => void google()}
          >
            Continue with Google
          </Outline>
          <Outline
            className='h-10 text-[13px]'
            icon={<BrandLogo brand='github' size={16} mono />}
            onClick={() => void github()}
          >
            Continue with GitHub
          </Outline>
        </div>
        <div className='flex items-center gap-3 font-mono text-[10px] tracking-[0.17em] text-(--faint)'>
          <span className='h-px flex-1 bg-(--hair)' />
          OR
          <span className='h-px flex-1 bg-(--hair)' />
        </div>
        <form
          noValidate
          className='grid gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <Field label='Full name'>
            {(props) => (
              <Input
                {...props}
                value={name}
                placeholder='Your name'
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Field label='Email address'>
            {(props) => (
              <Input
                {...props}
                type='email'
                value={email}
                placeholder='you@example.com'
                onChange={(event) => setEmail(event.target.value)}
              />
            )}
          </Field>
          <Primary type='submit' className='h-10' icon={<Mail size={15} />}>
            Email me a code
          </Primary>
        </form>
        {error && <Note tone='red'>{error}</Note>}
        <p className='text-[11px] leading-4 text-(--faint)'>
          By continuing you agree to the{' '}
          <LinkButton onClick={() => openUrl('https://www.spheron.network/terms-of-service/')}>
            Terms of Service
          </LinkButton>
          . Simulated sign-in. New to GPU rental? Read the{' '}
          <LinkButton onClick={() => openUrl(`${DOCS}/quick-start`)}>quick start</LinkButton>.
        </p>
      </div>
    </Stage>
  );
}

/** First visit: everything on Spheron belongs to a team. */
export function NameTeam(): React.JSX.Element {
  const account = me();
  const [name, setName] = useState(`${account?.displayName.split(' ')[0] ?? 'My'}'s Team`);
  const clean = name.trim();
  return (
    <Stage>
      <form
        className='grid gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          if (clean) createTeam(clean);
        }}
      >
        <div>
          <h1 className='font-mono text-xl font-bold'>Name your team</h1>
          <p className='mt-2 text-[13px] leading-5 text-(--muted)'>
            Credits, SSH keys, volumes and instances belong to a team. You can rename it and invite people
            later.
          </p>
        </div>
        <Field label='Team name' hint={`Signed in as ${account?.email ?? account?.displayName ?? ''}`}>
          {(props) => (
            <Input
              {...props}
              value={name}
              maxLength={50}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Primary type='submit' className='h-10' disabled={!clean}>
          Create team
        </Primary>
      </form>
    </Stage>
  );
}
