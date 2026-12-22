import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, CircleAlert, CircleUser, Menu as MenuIcon, Search } from 'lucide-react';
import { Menu } from '@/ui/menu';
import { A, useNav } from '../kit/nav';
import type { ReactNode } from 'react';

/** The look of eCorp 2.0, the Division's newer portal. */

export const POPPINS = { fontFamily: "'Poppins', var(--font-sans)" };
export const LOGO = 'https://icis.corp.delaware.gov/ecorp2/corp-new-logo-transparent1000.png';
const ECORP = 'https://icis.corp.delaware.gov/ecorp2';
export const SERVICES = `${ECORP}/services`;
const CORP = 'https://corp.delaware.gov';

const MENUS: [string, [string, string][]][] = [
  [
    'Services',
    [
      ['Electronic Filing and Certificate Request', `${SERVICES}/filing`],
      ['Annual Reports and Taxes', 'https://icis.corp.delaware.gov/Ecorp/logintax.aspx'],
      ['Entity Search', 'https://icis.corp.delaware.gov/Ecorp/EntitySearch/NameSearch.aspx'],
      ['Good Standing Certificate', `${SERVICES}/good-standing`],
      ['Name Reservation', `${SERVICES}/name-reservation`],
      ['Validate a certificate', `${SERVICES}/validate`]
    ]
  ],
  [
    'Information',
    [
      ['How to form a new business entity', `${CORP}/howtoform/`],
      ['Frequently Asked Questions', `${CORP}/faqs/`],
      ['Registered agents', `${CORP}/agents/`]
    ]
  ],
  [
    'Forms & Fees',
    [
      ['Corporate forms', `${CORP}/corpforms/`],
      ['Fees', `${SERVICES}/fees`]
    ]
  ],
  ['Contact', [['Contact information', `${CORP}/contact/`]]]
];

function Nav({ stacked }: { stacked?: boolean }): React.JSX.Element {
  const { go } = useNav();
  return (
    <nav
      aria-label='Main'
      className={cn('flex text-[18px] leading-9', stacked ? 'flex-col px-5 pb-4' : 'flex-wrap gap-x-9')}
    >
      <button type='button' onClick={() => go(`${ECORP}/`)} className='text-left font-semibold'>
        Home
      </button>
      {MENUS.map(([label, items]) => (
        <Menu
          key={label}
          trigger={
            <button type='button' className='flex items-center gap-3'>
              {label} <ChevronDown size={18} />
            </button>
          }
          items={items.map(([name, to]) => ({ label: name, onSelect: () => go(to) }))}
        />
      ))}
    </nav>
  );
}

export function EcorpFrame({ children }: { children: ReactNode }): React.JSX.Element {
  const { go } = useNav();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState(false);
  const wide = 'mx-auto w-full max-w-[1148px] px-4';
  return (
    <div className='light @container h-full overflow-y-auto bg-white text-[#202020]' style={POPPINS}>
      <div className='bg-[#202020] text-white'>
        <p
          className={cn(
            wide,
            'flex items-center gap-4 py-4 text-[14px] leading-6 @3xl:text-[18px] @3xl:leading-9'
          )}
        >
          <CircleAlert size={27} className='shrink-0' /> Due to the high volume of request, it is taking
          longer than normal to process requests.
        </p>
      </div>
      <div className='bg-[#00415b] text-white'>
        <div className={cn(wide, 'flex min-h-[70px] items-center gap-6 @3xl:gap-16')}>
          <span className='shrink-0 leading-5'>
            <span className='block text-[14px] italic'>
              State of <span className='text-[#e6d480] not-italic'>◆ ◆ ◆</span>
            </span>
            <span className='text-[24px] font-semibold tracking-[-0.03em]'>Delaware</span>
          </span>
          <span className='text-[13px] @3xl:text-[16px]'>
            An official State of Delaware site.{' '}
            <button
              type='button'
              aria-expanded={why}
              onClick={() => setWhy(!why)}
              className='inline-flex items-center gap-2 font-semibold underline underline-offset-4'
            >
              Here’s how you know
              <ChevronDown size={14} className={why ? 'rotate-180' : ''} />
            </button>
          </span>
        </div>
        {why && (
          <p className={cn(wide, 'pb-4 text-[14px] leading-6')}>
            Official websites of the State of Delaware use addresses that end in delaware.gov, and share
            information only over an encrypted connection.
          </p>
        )}
      </div>
      <header className={wide}>
        <div className='flex items-center gap-4 py-6 @3xl:h-[148px]'>
          <button
            type='button'
            onClick={() => go(`${ECORP}/`)}
            className='flex items-center gap-4 text-left text-[18px] leading-6 font-semibold @3xl:gap-6 @3xl:text-[24px]'
          >
            {}
            <img src={LOGO} alt='' className='w-[72px] @3xl:w-[100px]' />
            Division of Corporations
          </button>
          <form
            className='ml-auto hidden h-[54px] @4xl:flex'
            onSubmit={(event) => {
              event.preventDefault();
              go(
                `https://icis.corp.delaware.gov/search${text.trim() ? `?name=${encodeURIComponent(text.trim())}` : ''}`
              );
            }}
          >
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-label='Enter your keywords'
              placeholder='Search...'
              className='w-[192px] rounded-l border border-[#595959] px-4 text-[16px] outline-none placeholder:text-[#bcbcbc] focus:border-[#005f85]'
            />
            <button
              type='submit'
              aria-label='Search'
              className='grid w-[94px] place-items-center rounded-r-lg bg-[#005f85] text-white hover:bg-[#004d6f]'
            >
              <Search size={30} strokeWidth={2.4} />
            </button>
          </form>
          <button
            type='button'
            onClick={() => go(`${SERVICES}/my-filings`)}
            className='hidden h-[54px] items-center gap-2.5 rounded-lg border-[3px] border-[#00425c] bg-[#e7f7fe] px-6 text-[16px] font-semibold text-[#00425c] hover:bg-white @2xl:flex @4xl:ml-0 @2xl:ml-auto'
          >
            <CircleUser size={21} /> Sign in to myEcorp
          </button>
          <button
            type='button'
            aria-label='Menu'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className='ml-auto @2xl:hidden'
          >
            <MenuIcon size={28} />
          </button>
        </div>
        <div className='hidden pb-8 @2xl:block'>
          <Nav />
        </div>
        {open && (
          <div className='border-t border-black/10 pt-2 @2xl:hidden'>
            <Nav stacked />
            <button
              type='button'
              onClick={() => go(`${SERVICES}/my-filings`)}
              className='px-5 pb-4 text-[18px]'
            >
              Sign in to myEcorp
            </button>
          </div>
        )}
      </header>
      <main className='min-h-[460px]'>{children}</main>
      <footer className='bg-[#00415b] text-[16px] text-white'>
        <div className={cn(wide, 'grid gap-8 py-8 @2xl:grid-cols-[88px_1fr_1fr_1fr] @2xl:gap-14')}>
          <span className='grid size-[88px] place-items-center rounded-lg bg-white p-1'>
            {}
            <img src={LOGO} alt='Delaware Division of Corporations' />
          </span>
          {(
            [
              [
                'How can we help?',
                [
                  ['Important Links', `${CORP}/`],
                  ['Contact information', `${CORP}/contact/`]
                ]
              ],
              [
                'Quick Links',
                [
                  ['Division of Corporation Website', `${CORP}/`],
                  ['Freedom of Information Act', 'https://sos.delaware.gov/foia-request/']
                ]
              ],
              [
                'Delaware.gov',
                [
                  ['State Directory', 'https://delaware.gov/directory/'],
                  ['Delaware News', 'https://news.delaware.gov/'],
                  ['Contact State Agency', 'https://delaware.gov/contact/']
                ]
              ]
            ] as const
          ).map(([title, links]) => (
            <div key={title}>
              <p className='mb-3 text-[22px] leading-9 font-bold'>{title}</p>
              {links.map(([label, to]) => (
                <A key={label} to={to} className='block py-1.5 hover:underline'>
                  {label}
                </A>
              ))}
            </div>
          ))}
        </div>
      </footer>
    </div>
  );
}

export const PRIMARY =
  'inline-flex h-[54px] items-center justify-center gap-2 rounded-lg bg-[#005f85] px-6 text-[18px] font-semibold text-white hover:bg-[#004d6f] disabled:bg-[#005f85]/45';
export const SECONDARY =
  'inline-flex h-[54px] items-center justify-center gap-2 rounded-lg border-[3px] border-[#00425c] bg-[#e7f7fe] px-6 text-[16px] font-semibold text-[#00425c] hover:bg-white';

export function PageBody({
  title,
  lead,
  children
}: {
  title: string;
  lead?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className='bg-[#e7f7fe] py-10'>
      <section className='mx-auto w-[calc(100%-24px)] max-w-[1116px] rounded-lg border-l-[10px] border-[#005f85] bg-white px-5 py-9 @3xl:px-12'>
        <h1 className='text-[28px] leading-tight font-semibold @3xl:text-[36px]'>{title}</h1>
        {lead && <div className='mt-3 max-w-[760px] text-[16px] leading-7 text-[#404040]'>{lead}</div>}
        <div className='mt-7'>{children}</div>
      </section>
    </div>
  );
}

export const FIELD =
  'mt-1.5 h-12 w-full rounded border border-[#595959] bg-white px-3.5 text-[16px] outline-none focus:border-[#005f85] focus:shadow-[0_0_0_2px_#005f8540]';
export function Labelled({
  label,
  hint,
  children,
  className
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <label className={cn('block text-[16px] leading-6 font-semibold', className)}>
      {label}
      {children}
      {hint && <span className='mt-1 block text-[14px] font-normal text-[#595959]'>{hint}</span>}
    </label>
  );
}
export const Notice = ({
  tone,
  children
}: {
  tone: 'red' | 'blue' | 'green';
  children: ReactNode;
}): React.JSX.Element => (
  <div
    role={tone === 'red' ? 'alert' : 'status'}
    className={cn(
      'mb-6 rounded-lg border-l-[6px] px-5 py-4 text-[16px] leading-6',
      {
        red: 'border-[#b3261e] bg-[#fdeceb]',
        blue: 'border-[#005f85] bg-[#ebf4f7]',
        green: 'border-[#2e7d32] bg-[#edf7ed]'
      }[tone]
    )}
  >
    {children}
  </div>
);
