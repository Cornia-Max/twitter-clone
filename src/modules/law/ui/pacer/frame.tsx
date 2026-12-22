import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { signOut, useAccount } from '@/world/accounts';
import { ColumnBadge, PacerLogo } from '../marks';
import { visit } from '../route';
import styles from '../law.module.css';
import type { ReactNode } from 'react';

export const Flag = ({ className }: { className?: string }): React.JSX.Element => (
  <svg viewBox='0 0 16 11' aria-hidden className={className}>
    <path fill='#fff' d='M0 0h16v11H0z' />
    <path fill='#db3e1f' d='M0 0h16v1H0zm0 2h16v1H0zm0 2h16v1H0zm0 2h16v1H0zm0 2h16v1H0zm0 2h16v1H0z' />
    <path fill='#1e33b1' d='M0 0h7v6H0z' />
    <path
      fill='#fff'
      d='M1 1h1v1H1zm2 0h1v1H3zm2 0h1v1H5zM2 2h1v1H2zm2 0h1v1H4zM1 3h1v1H1zm2 0h1v1H3zm2 0h1v1H5zM2 4h1v1H2zm2 0h1v1H4z'
    />
  </svg>
);

export const SignInIcon = ({ className }: { className?: string }): React.JSX.Element => (
  <svg viewBox='0 0 512 512' aria-hidden className={className} fill='currentColor'>
    <path d='M416 448h-84c-6.6 0-12-5.4-12-12v-40c0-6.6 5.4-12 12-12h84c17.7 0 32-14.3 32-32V160c0-17.7-14.3-32-32-32h-84c-6.6 0-12-5.4-12-12V76c0-6.6 5.4-12 12-12h84c53 0 96 43 96 96v192c0 53-43 96-96 96zm-47-201L201 79c-15-15-41-4.5-41 17v96H24c-13.3 0-24 10.7-24 24v96c0 13.3 10.7 24 24 24h136v96c0 21.5 26 32 41 17l168-168c9.3-9.4 9.3-24.6 0-34z' />
  </svg>
);

/** Login, registration and the Case Locator share this head: black strip, logo, blue band. */
export function PacerFrame({
  title,
  badge,
  children
}: {
  title: string;
  badge?: string;
  children: ReactNode;
}): React.JSX.Element {
  const account = useAccount('pacer');
  return (
    <div
      className={cn(
        styles.franklin,
        'light flex h-full flex-col overflow-y-auto bg-[#f9f9f9] text-[15px] text-black'
      )}
    >
      <div className='flex shrink-0 items-center justify-between gap-3 bg-black px-4 py-[3px] text-white @3xl:px-[45px]'>
        <p className='flex min-w-0 items-center gap-2 text-[12px] @3xl:text-[15px]'>
          <Flag className='h-[11px] w-4 shrink-0' />
          <span className='truncate'>An official website of the United States government.</span>
          <SimMark provenance='simulated' />
        </p>
        {account ? (
          <button className='shrink-0 text-[12px]' onClick={() => signOut('pacer')}>
            {account.username} | Logout
          </button>
        ) : (
          <button
            className='flex shrink-0 items-center gap-1 text-[12px]'
            onClick={() => visit('https://pacer.login.uscourts.gov/csologin/login.jsf')}
          >
            Log in<span className='hidden @3xl:inline'>to PACER Systems</span>
            <SignInIcon className='size-3.5' />
          </button>
        )}
      </div>
      <button
        className='shrink-0 bg-white pt-[5px] pb-[3px] text-center'
        onClick={() => visit('https://pacer.uscourts.gov/')}
      >
        <PacerLogo className='mx-auto h-10 w-[168px] text-[#002e6d]' />
        <span className='block text-[12px] leading-[17px] text-[#005ea2]'>
          Public Access To Court Electronic Records
        </span>
      </button>
      <div className='relative h-[76px] shrink-0 bg-[#005ea2] pt-[29px] text-center text-white'>
        <ColumnBadge
          className={cn(
            'absolute -top-[5px] left-1/2 size-[35px] -translate-x-[24px]',
            badge ?? 'text-[#5a4842]'
          )}
        />
        <h1 className='truncate px-3 text-[28px] leading-[44px] font-extralight [text-shadow:1px_1px_0_#3b2b1f] @2xl:text-[40px]'>
          {title}
        </h1>
      </div>
      <div className='flex-1'>{children}</div>
      <footer className='mt-10 shrink-0 border-t border-[#ddd] bg-white px-4 py-5 text-[15px] @3xl:px-[45px]'>
        <div className='flex flex-wrap justify-between gap-4'>
          <button className='hover:underline' onClick={() => visit('https://pacer.uscourts.gov/help/faqs')}>
            PACER FAQ
          </button>
          <button
            className='hover:underline'
            onClick={() => visit('https://pacer.uscourts.gov/policy-procedures')}
          >
            Privacy &amp; Security
          </button>
          <button className='hover:underline' onClick={() => visit('https://pacer.uscourts.gov/help')}>
            Contact Us
          </button>
        </div>
      </footer>
    </div>
  );
}

export const blueButton =
  'h-[32px] rounded-[3px] border border-[#1b4579] bg-linear-to-b from-[#3465a4] to-[#1d4e8f] px-[15px] text-[15px] text-white hover:to-[#163f75] disabled:opacity-50';
export const pacerField =
  'h-[27px] w-full rounded-[3px] border border-[#a6a6a6] bg-[#fbfbfb] px-1 text-[15px] text-[#333] outline-none focus:border-[#0f73e6] focus:shadow-[0_0_5px_#5897fb]';
