import { useState } from 'react';
import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { accountsOf, checkCode, createAccount, sendCode, signIn } from '@/world/accounts';
import { playerName } from '@/world/player';
import { enterWithGitHub, enterWithGoogle } from '../shared/account';
import { Button, Field, Input, Modal, Note } from './kit';
import type { FormEvent } from 'react';

type Mode = 'login' | 'signup' | 'code';

/** The login window that opens over the marketplace, which itself can be browsed without an account. */
export function LoginModal({
  open,
  onClose,
  onDone
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<string | null>): Promise<void> => {
    setBusy(true);
    setError(null);
    setError(await work());
    setBusy(false);
  };
  const turn = (next: Mode): void => (setMode(next), setError(null));
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void run(async () => {
      const address = email.trim();
      if (mode === 'login') {
        const result = await signIn('vast', address, password);
        if (!result.ok)
          return result.error === 'unknown'
            ? 'No account with this email. Sign up first.'
            : 'Wrong password.';
        return (onDone(), null);
      }
      if (mode === 'signup') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return 'Enter a valid email address.';
        if (accountsOf('vast').some((a) => a.email?.toLowerCase() === address.toLowerCase()))
          return 'This email is already registered. Log in instead.';
        if (password.length < 8) return 'The password needs at least 8 characters.';
        sendCode('vast', { label: 'Vast.ai', channel: 'email', digits: 6 });
        return (turn('code'), null);
      }
      const answer = checkCode('vast', code);
      if (answer !== 'ok')
        return answer === 'wrong' ? 'That code is not right.' : 'The code has expired. Send a new one.';
      await createAccount({ service: 'vast', displayName: playerName(), email: address, password });
      return (onDone(), null);
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'login' ? 'Login' : mode === 'signup' ? 'Sign Up' : 'Verify your email'}
    >
      <form onSubmit={submit} className='grid grid-cols-1 gap-4'>
        {mode === 'code' ? (
          <>
            <p className='text-sm text-neutral-600'>We sent a six digit code to {email}.</p>
            <Field label='Code'>
              <Input
                name='code'
                inputMode='numeric'
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
          </>
        ) : (
          <>
            <div className='grid grid-cols-1 gap-2'>
              <Button
                className='w-full'
                disabled={busy}
                onClick={() =>
                  void run(async () => ((await enterWithGoogle('vast', 'Vast.ai')) ? (onDone(), null) : null))
                }
              >
                <BrandLogo brand='google' size={16} /> Continue with Google
              </Button>
              <Button
                className='w-full'
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    (await enterWithGitHub('vast'))
                      ? (onDone(), null)
                      : 'You are not signed in to GitHub in this browser.'
                  )
                }
              >
                <BrandLogo brand='github' size={16} /> Continue with GitHub
              </Button>
            </div>
            <div className='flex items-center gap-3 text-xs text-neutral-500'>
              <span className='h-px flex-1 bg-neutral-200' /> OR{' '}
              <span className='h-px flex-1 bg-neutral-200' />
            </div>
            <Field label='Email'>
              <Input
                name='email'
                inputMode='email'
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label='Password' hint="Simulated sign-in. Don't use a real password.">
              <Input
                name='password'
                type='password'
                autoComplete='new-password'
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </>
        )}
        {error && <Note tone='error'>{error}</Note>}
        <Button type='submit' tone='primary' className='w-full' busy={busy}>
          {mode === 'login' ? 'Login' : mode === 'signup' ? 'Sign Up' : 'Verify'}
        </Button>
        <p className='text-center text-sm text-neutral-600'>
          {mode === 'code' ? (
            <>
              <button
                type='button'
                className='text-[#2f5bff] hover:underline'
                onClick={() => sendCode('vast', { label: 'Vast.ai', channel: 'email', digits: 6 })}
              >
                Send a new code
              </button>
              {' or '}
              <button
                type='button'
                className='text-[#2f5bff] hover:underline'
                onClick={() => openApp('gmail')}
              >
                open Gmail
              </button>
            </>
          ) : (
            <>
              {mode === 'login' ? 'New to Vast.ai? ' : 'Already have an account? '}
              <button
                type='button'
                className='text-[#2f5bff] hover:underline'
                onClick={() => turn(mode === 'login' ? 'signup' : 'login')}
              >
                {mode === 'login' ? 'Sign up' : 'Log in'}
              </button>
            </>
          )}
        </p>
      </form>
    </Modal>
  );
}
