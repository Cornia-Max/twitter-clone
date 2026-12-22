import { useState } from 'react';
import cn from 'clsx';
import { Mail } from 'lucide-react';
import { playerEmail } from '@/world/comms';
import { SimMark } from '@/ui/sim-mark';
import { visit } from '../route';
import { mailSignInLink } from '../../engine/portal';
import { ClioGem } from '../marks';
import styles from '../law.module.css';
import { Button, FIELD, INK, Problem, SOFT } from './parts';

const isAddress = (text: string): boolean => /^\S+@\S+\.\S+$/.test(text);

export function SignIn({ expired }: { expired: boolean }): React.JSX.Element {
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [sent, setSent] = useState('');
  const [error, setError] = useState(expired ? 'This link does not work any more. Ask for a new one.' : '');
  const send = (): void => {
    const address = email.trim();
    if (!isAddress(address)) return setError('Enter a valid email address.');
    setError('');
    mailSignInLink(address);
    setSent(address);
  };
  return (
    <div
      className={cn(
        styles.clio,
        INK,
        'light flex h-full flex-col items-center justify-center overflow-y-auto bg-[#f0f3f5] p-4'
      )}
    >
      <form
        noValidate
        className='w-full max-w-[384px] rounded-[12px] bg-white px-8 pt-10 pb-8 text-center shadow-[0_1px_3px_rgba(30,38,53,.12)]'
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {sent ? (
          <>
            <Mail className='mx-auto size-12 text-[#2f394b]' strokeWidth={1.4} />
            <h1 className='mt-5 text-[22px] font-bold'>Check your email</h1>
            <p className={cn(SOFT, 'mt-2 text-[15px]')}>We sent a sign in link to {sent}.</p>
            <Button
              type='button'
              className='mt-6 h-12 w-full'
              onClick={() => visit('https://mail.google.com/')}
            >
              Open Gmail
            </Button>
            <button type='button' className='mt-4 text-[15px] text-[#006cd8]' onClick={send}>
              Resend link
            </button>
          </>
        ) : (
          <>
            <ClioGem className='mx-auto size-12 text-[#2f394b]' />
            <h1 className='mt-5 text-[22px] font-bold'>Clio for Clients</h1>
            <p className={cn(SOFT, 'mt-1.5 text-[15px]')}>Sign in to your secure portal</p>
            <label className='mt-7 block text-left text-[14px] font-medium'>
              Email
              <input
                type='email'
                className={cn(FIELD, 'mt-1.5 font-normal')}
                value={email}
                onChange={({ target }) => setEmail(target.value)}
              />
            </label>
            <div className='mt-2 text-left'>
              <Problem>{error}</Problem>
            </div>
            <Button className='mt-4 h-12 w-full'>Continue</Button>
          </>
        )}
      </form>
      <p className={cn(SOFT, 'mt-6 flex items-center gap-2 text-[13px]')}>
        Need help? Contact your law firm. <SimMark provenance='simulated' />
      </p>
    </div>
  );
}
