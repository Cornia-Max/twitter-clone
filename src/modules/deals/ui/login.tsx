import { useState } from 'react';
import { continueWithGoogle } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { accountsOf, createAccount, signIn, switchAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { usePlayer } from '@/world/player';
import { Button, Field, Logo, Out } from './parts';

export const SERVICE = 'docusign';

/** account.docusign.com: email first, then the password, or a new account. */
export function Login(): React.JSX.Element {
  const me = usePlayer();
  const [step, setStep] = useState<'email' | 'password' | 'signup'>('email');
  const [email, setEmail] = useState(playerEmail()?.email ?? '');
  const [name, setName] = useState(me ? `${me.firstName} ${me.lastName}` : '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const valid = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim());
  const known = (): boolean =>
    accountsOf(SERVICE).some((account) => account.email?.toLowerCase() === email.trim().toLowerCase());

  const submit = async (): Promise<void> => {
    setError(undefined);
    if (!valid) return setError('Enter a valid email address.');
    if (step === 'email')
      return known()
        ? setStep('password')
        : setError('We could not find an account for this email. Sign up for free.');
    if (step === 'signup') {
      if (known()) return setError('There is already an account with this email.');
      if (name.trim().length < 2) return setError('Enter your name.');
      if (password.length < 8) return setError('The password needs at least 8 characters.');
      setBusy(true);
      await createAccount({ service: SERVICE, displayName: name.trim(), email: email.trim(), password });
      return setBusy(false);
    }
    setBusy(true);
    const result = await signIn(SERVICE, email, password);
    setBusy(false);
    if (!result.ok) setError('The email or password you entered is incorrect.');
  };

  const google = async (): Promise<void> => {
    const user = await continueWithGoogle({ service: SERVICE, appName: 'Docusign' });
    if (!user) return;
    const existing = accountsOf(SERVICE).find((account) => account.email === user.email);
    if (existing) switchAccount(existing.id);
    else
      await createAccount({
        service: SERVICE,
        displayName: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
        via: 'google'
      });
  };

  const change = (to: typeof step): void => {
    setError(undefined);
    setPassword('');
    setStep(to);
  };

  return (
    <div className='flex h-full flex-col overflow-y-auto bg-[#f7f6f7]'>
      <header className='h-16 shrink-0 bg-white @2xl:block' />
      <main className='flex flex-1 items-start justify-center @2xl:items-center @2xl:py-10'>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className='w-full bg-white px-6 py-10 @2xl:max-w-[556px] @2xl:rounded-[4px] @2xl:border @2xl:border-[#19182326] @2xl:px-16 @2xl:py-16'
        >
          <Logo height={24} />
          <h1 className='mt-8 text-[24px] leading-[30px]'>
            {step === 'signup' ? 'Create your free account' : 'Log in to Docusign'}
          </h1>
          <p className='mt-8 text-[16px] leading-6'>
            {step === 'email'
              ? 'Enter your email to log in.'
              : step === 'password'
                ? 'Enter your password to log in.'
                : 'Sign and send documents. No credit card required.'}
          </p>
          <div className='mt-8 space-y-5'>
            {step === 'password' ? (
              <p className='flex items-center justify-between gap-3 text-[14px]'>
                <span className='truncate font-medium'>{email}</span>
                <button
                  type='button'
                  className='shrink-0 text-[#4100ca] hover:underline'
                  onClick={() => change('email')}
                >
                  Change
                </button>
              </p>
            ) : (
              <>
                {step === 'signup' && (
                  <Field
                    label='Full Name'
                    required
                    value={name}
                    autoComplete='off'
                    onChange={({ target }) => setName(target.value)}
                  />
                )}
                <Field
                  label='Email'
                  required
                  type='email'
                  value={email}
                  autoComplete='off'
                  onChange={({ target }) => setEmail(target.value)}
                />
              </>
            )}
            {step !== 'email' && (
              <Field
                label='Password'
                required
                type='password'
                value={password}
                autoComplete='off'
                onChange={({ target }) => setPassword(target.value)}
                hint="Simulated sign-in. Don't use a real password."
              />
            )}
            {error && (
              <p role='alert' className='rounded-[4px] bg-[#c705470f] px-3 py-2 text-[14px] text-[#c70547]'>
                {error}
              </p>
            )}
          </div>
          <Button type='submit' look='dark' disabled={busy} className='mt-8 w-full'>
            {step === 'email' ? 'Next' : step === 'password' ? 'Log In' : 'Get Started'}
          </Button>
          <Button
            look='soft'
            className='mt-4 w-full'
            onClick={() => change(step === 'signup' ? 'email' : 'signup')}
          >
            {step === 'signup' ? 'Log In' : 'Sign Up for Free'}
          </Button>
          <Button look='outline' className='mt-4 w-full' onClick={() => void google()}>
            <BrandLogo brand='google' size={18} /> Continue with Google
          </Button>
        </form>
      </main>
      <footer className='flex min-h-[51px] shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#ccc] bg-white px-6 py-3 text-[10px] leading-3'>
        <span className='flex items-center gap-1.5'>
          Powered by <Logo height={11} />
        </span>
        {[
          ['Contact Us', 'https://support.docusign.com'],
          ['Terms of Use', 'https://www.docusign.com/legal/terms-and-conditions'],
          ['Privacy', 'https://www.docusign.com/privacy'],
          ['Intellectual Property', 'https://www.docusign.com/legal/intellectual-property'],
          ['Trust', 'https://www.docusign.com/trust']
        ].map(([label, url]) => (
          <Out key={label} href={url}>
            {label}
          </Out>
        ))}
        <span className='@4xl:ml-auto'>Copyright &copy; 2026 Docusign, Inc. All rights reserved</span>
      </footer>
    </div>
  );
}
