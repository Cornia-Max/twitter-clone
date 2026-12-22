import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { continueWithGoogle } from '@/os/api';
import { playerEmail } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { Spinner } from '@/ui/spinner';
import { SimMark } from '@/ui/sim-mark';
import { useHeld } from '@/world/levers';
import { enter, isNew, mailCode, problemWith } from '../engine/login';

export interface LoginLook {
  input: string;
  button: string;
  google: string;
  quiet: string;
}

/** Google, or a code sent to the player's mailbox. Every login of this module, in the clothes of whoever shows it. */
export function LoginForm({
  service,
  appName,
  look,
  onDone,
  googleOnly,
  divider = 'OR'
}: {
  service: string;
  appName: string;
  look: LoginLook;
  onDone: () => void;
  googleOnly?: boolean;
  divider?: string;
}): React.JSX.Element {
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1000);
  const held = useHeld('sign_in', service);

  const google = async (): Promise<void> => {
    setError(null);
    setBusy(true);
    const person = await continueWithGoogle({ service, appName });
    if (person) {
      await enter(service, { ...person, via: 'google' });
      onDone();
    }
    setBusy(false);
  };
  const send = (): void => {
    const result = mailCode(service, appName, email);
    setError(result.ok ? null : result.message);
    if (result.ok) setSentAt(now);
  };
  const confirm = async (): Promise<void> => {
    const problem = problemWith(service, code);
    setError(problem);
    if (problem) return;
    setBusy(true);
    await enter(service, { name: name.trim() || email.split('@')[0], email, via: 'password' });
    onDone();
  };
  const alert = error && (
    <p role='alert' className='text-[13px] leading-5 text-red-700 dark:text-red-300'>
      {error}
    </p>
  );

  if (sentAt !== null) {
    const wait = Math.max(0, Math.ceil((sentAt + 30_000 - now) / 1000));
    return (
      <form
        className='grid gap-3 text-left'
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <p className={cn('text-center text-sm leading-5', look.quiet)}>
          We sent a code to <b className='font-semibold'>{email}</b>
        </p>
        <input
          autoFocus
          aria-label='Verification code'
          inputMode='numeric'
          autoComplete='one-time-code'
          maxLength={6}
          placeholder='Enter the 6-digit code'
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
          className={cn(look.input, 'text-center tracking-widest placeholder:tracking-normal')}
        />
        {isNew(service, email) && (
          <input
            aria-label='Your name'
            placeholder='Your name'
            autoComplete='name'
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={look.input}
          />
        )}
        {alert}
        <button type='submit' disabled={code.length < 6 || busy} className={look.button}>
          {busy ? <Spinner size={16} /> : 'Verify and continue'}
        </button>
        <div className={cn('flex justify-between text-[13px]', look.quiet)}>
          <button
            type='button'
            className='cursor-pointer hover:underline'
            onClick={() => {
              setSentAt(null);
              setCode('');
              setError(null);
            }}
          >
            Use another method
          </button>
          <button
            type='button'
            disabled={wait > 0}
            onClick={send}
            className='cursor-pointer enabled:hover:underline disabled:cursor-default'
          >
            {wait > 0 ? `Resend in ${wait} s` : 'Resend code'}
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className='grid gap-3 text-left'>
      {held?.answer && (
        <p
          role='status'
          className='rounded-lg border border-amber-600/40 bg-amber-500/10 px-3.5 py-2.5 text-[13px] leading-5'
        >
          {held.answer.text} <SimMark provenance='simulated' />
        </p>
      )}
      <button type='button' disabled={busy} onClick={() => void google()} className={look.google}>
        {busy ? <Spinner size={16} /> : <BrandLogo brand='google' size={17} />}
        Continue with Google
      </button>
      {!googleOnly && (
        <>
          <div className={cn('text-center text-xs', look.quiet)}>{divider}</div>
          <form
            noValidate
            className='grid gap-3'
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <input
              type='email'
              aria-label='Email'
              placeholder='Enter your email'
              autoComplete='email'
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={look.input}
            />
            <button type='submit' className={look.button}>
              Continue with email
            </button>
          </form>
        </>
      )}
      {alert}
      <p className={cn('text-center text-xs leading-4', look.quiet)}>
        Simulated sign-in. Don&apos;t use a real password.
      </p>
    </div>
  );
}
