import cn from 'clsx';
import { Search } from 'lucide-react';
import { A, useNav } from '../kit/nav';
import type { ReactNode } from 'react';

const IRS = 'https://www.irs.gov';
const NAV: [string, string][] = [
  ['File', `${IRS}/filing`],
  ['Pay', `${IRS}/payments`],
  ['Refunds', `${IRS}/refunds`],
  ['Credits & Deductions', `${IRS}/credits-and-deductions`],
  ['Forms', `${IRS}/forms-instructions`],
  ['Report Fraud', `${IRS}/help/report-fraud`]
];
const SIDE: [string, string][] = [
  ['Help', `${IRS}/help/let-us-help-you`],
  ['News', `${IRS}/newsroom`],
  ['Tax Pros', `${IRS}/tax-professionals`]
];

/** Head and body of irs.gov, for the pages that do something. */
export function IrsFrame({ children }: { children: ReactNode }): React.JSX.Element {
  const { go } = useNav();
  const wide = 'mx-auto w-full max-w-[1160px] px-4';
  return (
    <div className='light @container h-full overflow-y-auto bg-white font-source text-[16px] leading-6 text-[#1b1b1b]'>
      <header className='bg-[#002d62] pb-5 text-white'>
        <p className='pt-1.5 text-center text-[12px] leading-4 text-[#d6d7d9]'>
          An official website of the United States government
        </p>
        <div className={cn(wide, 'flex h-[86px] items-center gap-5 @3xl:gap-7')}>
          <button type='button' aria-label='IRS home' onClick={() => go(`${IRS}/`)} className='shrink-0'>
            {}
            <img
              src='https://www.irs.gov/themes/custom/pup_irs_barrio/logo.svg'
              alt='IRS'
              className='h-[38px]'
            />
          </button>
          <form
            className='flex h-[38px] min-w-0 flex-1 items-center gap-2 rounded-full border border-[#58b4ff] pl-3.5'
            onSubmit={(event) => {
              event.preventDefault();
              const text = String(new FormData(event.currentTarget).get('search') ?? '').trim();
              if (text) go(`${IRS}/site-index-search?search=${encodeURIComponent(text)}`);
            }}
          >
            <Search size={16} strokeWidth={2.6} className='shrink-0 text-[#73b3e7]' />
            <input
              name='search'
              aria-label='Search IRS tasks, forms, and answers'
              placeholder='Search'
              className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-[#73b3e7]'
            />
          </form>
        </div>
        <div className='bg-[#002346]'>
          <nav
            aria-label='Main navigation'
            className={cn(
              wide,
              'no-scrollbar flex h-[62px] items-center gap-10 overflow-x-auto pl-9 whitespace-nowrap'
            )}
          >
            {NAV.map(([label, to]) => (
              <A key={label} to={to} className='font-bold hover:underline'>
                {label}
              </A>
            ))}
            <span className='ml-auto hidden gap-8 @4xl:flex'>
              {SIDE.map(([label, to]) => (
                <A key={label} to={to} className='hover:underline'>
                  {label}
                </A>
              ))}
            </span>
          </nav>
        </div>
      </header>
      <main className='-mt-5 min-h-[480px] rounded-t-3xl bg-white pb-16'>
        <div className={cn(wide, 'pt-5')}>{children}</div>
      </main>
    </div>
  );
}
export const BLUE =
  'inline-flex h-11 items-center justify-center rounded bg-[#00599c] px-6 font-bold text-white hover:bg-[#003e6e] disabled:bg-[#00599c]/45';
export const WHITE =
  'inline-flex h-11 items-center justify-center rounded border-2 border-[#00599c] px-6 font-bold text-[#00599c] hover:bg-[#e7f6f8]';
