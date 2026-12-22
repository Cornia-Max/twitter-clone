import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Menu, Phone, Search, X } from 'lucide-react';
import { openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { conedMark } from '../../bill/coned';
import { jpsMark } from '../../bill/jps';
import { pgeMark } from '../../bill/pge';
import { inkOn } from '../../bill/words';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import type { PortalStyle, Provider } from '../../engine/providers';

/** What differs between the customer areas: type, colours, corners. The pages are written once against these. */
const VARS: Record<Exclude<PortalStyle, 'plain'>, Record<string, string>> = {
  coned: {
    '--font': "'Open Sans', Arial, sans-serif",
    '--head': "'Lexend', 'Open Sans', sans-serif",
    '--main': '#0078cf',
    '--link': '#0078d2',
    '--btn': '#0078cf',
    '--btn-ink': '#ffffff',
    '--btn-r': '30px',
    '--ink': '#000000',
    '--soft': '#5a5a5a',
    '--ground': '#ffffff',
    '--band': '#e6e6e6',
    '--card-r': '0px',
    '--line': '#c9c9c9'
  },
  pge: {
    '--font': "'Nunito', 'Nunito Sans', Arial, sans-serif",
    '--head': "'Outfit', 'Nunito', sans-serif",
    '--main': '#07679b',
    '--link': '#07679b',
    '--btn': '#fbbb36',
    '--btn-ink': '#1b1c1d',
    '--btn-r': '4px',
    '--ink': '#1b1c1d',
    '--soft': '#4f4f4f',
    '--ground': '#ffffff',
    '--band': '#f2f4f7',
    '--card-r': '4px',
    '--line': '#d4d7dc'
  },
  jps: {
    '--font': "'Open Sans', Arial, sans-serif",
    '--head': "'Open Sans', Arial, sans-serif",
    '--main': '#0a4da2',
    '--link': '#0a4da2',
    '--btn': '#0a4da2',
    '--btn-ink': '#ffffff',
    '--btn-r': '6px',
    '--ink': '#222222',
    '--soft': '#5f6368',
    '--ground': '#f5f6f8',
    '--band': '#fee300',
    '--card-r': '8px',
    '--line': '#dfe2e6'
  }
};

const mix = (colour: string, share: number): string => `color-mix(in srgb, ${colour} ${share}%, white)`;

function varsOf(provider: Provider): CSSProperties {
  if (provider.style !== 'plain') return VARS[provider.style] as CSSProperties;
  const light = inkOn(provider.colour) !== '#ffffff';
  return {
    '--font': "'Open Sans', Arial, sans-serif",
    '--head': "'Open Sans', Arial, sans-serif",
    '--main': provider.colour,
    '--link': light ? '#1a5fb4' : provider.colour,
    '--btn': provider.colour,
    '--btn-ink': inkOn(provider.colour),
    '--btn-r': '6px',
    '--ink': '#1f2328',
    '--soft': '#5b6370',
    '--ground': mix(provider.colour, 4),
    '--band': mix(provider.colour, 10),
    '--card-r': '10px',
    '--line': '#dcdfe4'
  } as CSSProperties;
}

const FONTS: Record<PortalStyle, string> = {
  coned: 'Lexend:wght@400;500;700;800&family=Open+Sans:wght@400;600;700;800',
  pge: 'Nunito:wght@400;600;700&family=Outfit:wght@500;600;700',
  jps: 'Open+Sans:wght@400;600;700',
  plain: 'Open+Sans:wght@400;600;700'
};

export function Mark({ provider, width }: { provider: Provider; width: number }): React.JSX.Element {
  const drawn = { coned: conedMark, pge: pgeMark, jps: jpsMark, plain: undefined }[provider.style]?.(width);
  // The drawings are ours, not something anybody sent.
  if (drawn) return <span className='block leading-none' dangerouslySetInnerHTML={{ __html: drawn }} />;
  if (provider.logo)
    return (
      <img
        src={provider.logo}
        alt=''
        referrerPolicy='no-referrer'
        className='block h-[68px] w-auto'
        onError={(event) => (event.currentTarget.style.display = 'none')}
      />
    );
  return (
    <span className='flex items-center gap-3 text-[22px] leading-7 font-bold whitespace-nowrap'>
      {!provider.domain.endsWith('.example') && (
        <span className='grid size-9 place-items-center rounded-[8px] bg-white'>
          <img
            src={`/api/mirror/favicon?domain=${provider.domain}&size=128`}
            alt=''
            className='size-7 rounded-[4px] object-contain'
          />
        </span>
      )}
      {provider.short}
    </span>
  );
}

/* --------------------------------------------------------- parts -------------------------------------------------- */

export function Button({
  tone = 'solid',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'solid' | 'line' | 'link' }): React.JSX.Element {
  return (
    <button
      type='button'
      {...props}
      className={cn(
        'cursor-pointer transition disabled:cursor-default',
        tone === 'link'
          ? 'text-left text-(--link) underline underline-offset-2 hover:no-underline disabled:opacity-50'
          : 'inline-flex min-h-11 items-center justify-center gap-2 rounded-(--btn-r) px-6 text-[16px] font-bold hover:brightness-95 disabled:bg-[#f0f0f0] disabled:text-[#a8a8a8] disabled:hover:brightness-100',
        tone === 'solid' && 'bg-(--btn) text-(--btn-ink)',
        tone === 'line' && 'border-2 border-(--link) bg-white text-(--link)',
        className
      )}
    />
  );
}

export function Card({
  title,
  action,
  children,
  className
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <section
      className={cn('rounded-(--card-r) border border-(--line) bg-white p-5 @3xl:p-6', className)}
      aria-label={title}
    >
      {title && (
        <div className='mb-3 flex items-baseline justify-between gap-3'>
          <h2 className='font-(family-name:--head) text-[19px] leading-7 font-bold'>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({
  tone = 'info',
  children
}: {
  tone?: 'info' | 'bad' | 'good';
  children: ReactNode;
}): React.JSX.Element {
  return (
    <p
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn(
        'rounded-(--card-r) border-l-4 px-4 py-3 text-[15px] leading-6',
        tone === 'info' && 'border-(--main) bg-[#eef4fa]',
        tone === 'bad' && 'border-[#c8102e] bg-[#fdf0f1]',
        tone === 'good' && 'border-[#2e8540] bg-[#eef7f0]'
      )}
    >
      {children}
    </p>
  );
}

/* --------------------------------------------------------- frame -------------------------------------------------- */

export interface Tab {
  label: string;
  path: string;
}

interface FrameProps {
  provider: Provider;
  path: string;
  tabs: Tab[];
  signedIn: boolean;
  go: (path: string) => void;
  signOut: () => void;
  children: ReactNode;
}

const CONED_NAV: [string, string][] = [
  ['Account & Billing', '/en/accounts-billing'],
  ['Services & Outages', '/en/services-outages'],
  ['Save Energy & Money', '/en/save-money'],
  ['Clean Energy', '/en/our-energy-future']
];

function ConedTop({ go }: Pick<FrameProps, 'go'>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <header className='font-(family-name:--head) text-[12.5px] font-medium'>
      <div className='flex h-[30px] items-center justify-end gap-6 bg-[#2a2a2a] px-6 text-white'>
        <button
          type='button'
          className='flex cursor-pointer items-center gap-1 hover:underline'
          onClick={() => go('/en/contact-us')}
        >
          <Phone size={12} /> Contact Us
        </button>
        <span className='flex items-center gap-1'>
          English <ChevronDown size={14} />
        </span>
      </div>
      <div className='flex h-[90px] items-stretch border-b border-[#5a5a5a] bg-white @max-3xl:h-[64px]'>
        <button
          type='button'
          aria-label='Con Edison'
          className='cursor-pointer pl-[34px] @max-3xl:pl-4'
          onClick={() => go('/en')}
        >
          <span dangerouslySetInnerHTML={{ __html: conedMark(192, '#0a99d6') }} />
        </button>
        <nav className='ml-auto hidden items-stretch @3xl:flex' aria-label='Main'>
          {CONED_NAV.map(([label, to]) => (
            <button
              key={to}
              type='button'
              onClick={() => go(to)}
              className='w-[150px] cursor-pointer border-l border-[#5a5a5a] px-7 text-center leading-[18px] hover:bg-[#f2f2f2]'
            >
              {label}
            </button>
          ))}
          <button
            type='button'
            onClick={() => go('/en/search')}
            className='flex w-[130px] cursor-pointer items-center justify-center gap-1 bg-[#0078cf] text-white'
          >
            <Search size={12} strokeWidth={3} /> Search
          </button>
        </nav>
        <button
          type='button'
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='ml-auto grid w-16 cursor-pointer place-items-center bg-[#0078cf] text-white @3xl:hidden'
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
      {open && (
        <nav className='border-b border-[#5a5a5a] bg-white @3xl:hidden' aria-label='Main'>
          {CONED_NAV.map(([label, to]) => (
            <button
              key={to}
              type='button'
              onClick={() => go(to)}
              className='block w-full cursor-pointer border-t border-(--line) px-4 py-4 text-left text-[15px]'
            >
              {label}
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}

const outside = (provider: Provider, path = ''): void => openUrl(`https://www.${provider.domain}${path}`);

const PGE_LINKS: [string, [string, string][]][] = [
  [
    'About',
    [
      ['About PG&E', '/en/about.html'],
      ['Company Information', '/en/about/company-information.html'],
      ['Giving Locally', '/en/about/giving-locally.html'],
      ['Careers', '/en/about/careers.html']
    ]
  ],
  [
    'News',
    [
      ['Currents', '/en/newsroom/currents.html'],
      ['Newsroom', '/en/newsroom.html']
    ]
  ],
  [
    'Contact Us',
    [
      ['Contact Us', '/en/contact-us.html'],
      ['Outages', '/en/outages-and-safety.html']
    ]
  ]
];
const PGE_SOCIAL: [string, string][] = [
  ['x', 'https://x.com/PGE4Me'],
  ['youtube', 'https://www.youtube.com/pgevideo']
];

function Foot({
  provider,
  go,
  signedIn
}: Pick<FrameProps, 'provider' | 'go' | 'signedIn'>): React.JSX.Element {
  if (provider.style === 'coned')
    return (
      <footer className='bg-(--band) px-6 py-[30px] text-center font-(family-name:--font) text-[12px] leading-[18px] font-semibold'>
        <p className='mx-auto max-w-[700px]'>
          Con Edison&apos;s account services and customer-specific information are solely intended for use by
          the customer who is the account holder or the customer&apos;s authorized agent. Any unauthorized
          entry or use of Con Edison&apos;s My Account system is prohibited. Violators will be prosecuted.
        </p>
        <p className='mx-auto mt-5 max-w-[700px]'>
          <button
            type='button'
            className='cursor-pointer underline'
            onClick={() => go(signedIn ? '/account/outage' : '')}
          >
            Report trouble
          </button>{' '}
          with your electric service or to check on the status of a previously reported electric service
          problem.
        </p>
        <p className='mt-10'>Customer service in this simulation: {provider.phone}</p>
      </footer>
    );
  if (provider.style === 'pge')
    return (
      <footer className='bg-[#f4f5f6] px-[max(1.25rem,calc(50cqw-520px))] pt-20 pb-20 text-(--soft)'>
        <div className='grid gap-8 @2xl:grid-cols-2 @4xl:grid-cols-4 @4xl:gap-0'>
          {PGE_LINKS.map(([title, links]) => (
            <div key={title}>
              <h2 className='font-(family-name:--head) text-[22px] leading-8 font-bold'>{title}</h2>
              {links.map(([label, to]) => (
                <button
                  key={to}
                  type='button'
                  onClick={() => outside(provider, to)}
                  className='mt-4 block cursor-pointer text-[18px] leading-7 text-(--link) first-of-type:mt-[18px] hover:underline'
                >
                  {label}
                </button>
              ))}
            </div>
          ))}
          <div>
            <h2 className='font-(family-name:--head) text-[22px] leading-8 font-bold'>Connect</h2>
            <div className='mt-4 flex gap-6'>
              {PGE_SOCIAL.map(([brand, url]) => (
                <button
                  key={brand}
                  type='button'
                  aria-label={brand}
                  onClick={() => openUrl(url)}
                  className='grid size-6 cursor-pointer place-items-center rounded-full bg-(--link) text-white'
                >
                  <BrandLogo brand={brand} mono size={13} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </footer>
    );
  return (
    <footer className='border-t border-(--line) bg-white px-[max(1.25rem,calc(50cqw-540px))] py-7 text-[13px] leading-5 text-(--soft)'>
      <p className='font-semibold text-(--ink)'>{provider.name}</p>
      <p>
        {provider.phone}
        {!provider.domain.endsWith('.example') && (
          <>
            {' | '}
            <button
              type='button'
              className='cursor-pointer text-(--link) hover:underline'
              onClick={() => outside(provider)}
            >
              {provider.domain}
            </button>
          </>
        )}
      </p>
    </footer>
  );
}

export function Frame({
  provider,
  path,
  tabs,
  signedIn,
  go,
  signOut,
  children
}: FrameProps): React.JSX.Element {
  const { style } = provider;
  const coloured = style === 'plain' && !provider.logo;
  return (
    <div
      style={varsOf(provider)}
      className='@container size-full overflow-y-auto bg-white font-(family-name:--font) text-[16px] leading-6 text-(--ink)'
    >
      <link
        rel='stylesheet'
        href={`https://fonts.googleapis.com/css2?family=${FONTS[style]}&display=swap`}
        precedence='default'
      />
      <div className='flex min-h-full flex-col'>
        {style === 'coned' ? (
          <ConedTop go={go} />
        ) : (
          <header
            className={cn(
              'flex items-center justify-between gap-4 px-[max(1.25rem,calc(50cqw-540px))]',
              style === 'pge' && 'h-[104px] px-[max(1.25rem,calc(50cqw-565px))]',
              style === 'jps' && 'h-[88px] border-b-[6px] border-(--band) bg-white',
              provider.logo && 'h-[81px] border-b border-(--line) bg-white',
              coloured && 'h-[72px] bg-(--main) text-(--btn-ink)'
            )}
          >
            <button
              type='button'
              aria-label={provider.name}
              className='cursor-pointer'
              onClick={() => go(signedIn ? '/account' : '')}
            >
              <Mark provider={provider} width={style === 'jps' ? 130 : 60} />
            </button>
            {signedIn && (
              <button
                type='button'
                onClick={signOut}
                className='cursor-pointer text-[15px] font-semibold hover:underline'
              >
                Sign out
              </button>
            )}
          </header>
        )}
        {signedIn && (
          <nav
            aria-label='My account'
            className={cn(
              'scrollbar-none flex shrink-0 overflow-x-auto border-b border-(--line) px-[max(0.5rem,calc(50cqw-556px))]',
              style === 'coned' ? 'bg-(--band)' : 'bg-white'
            )}
          >
            {tabs.map(({ label, path: to }) => {
              const here = to === '/account' ? path === to : path.startsWith(to);
              return (
                <button
                  key={to}
                  type='button'
                  aria-current={here ? 'page' : undefined}
                  onClick={() => go(to)}
                  className={cn(
                    'shrink-0 cursor-pointer border-b-[3px] px-4 py-3 text-[15px] font-semibold whitespace-nowrap',
                    here
                      ? 'border-(--main) text-(--ink)'
                      : 'border-transparent text-(--soft) hover:text-(--ink)'
                  )}
                >
                  {label}
                </button>
              );
            })}
            {style === 'coned' && (
              <button
                type='button'
                onClick={signOut}
                className='ml-auto shrink-0 cursor-pointer px-4 text-[15px] font-semibold text-(--link) underline'
              >
                Log Out
              </button>
            )}
          </nav>
        )}
        <main className={cn('flex-1', signedIn && style !== 'coned' && 'bg-(--ground)')}>{children}</main>
        <Foot provider={provider} go={go} signedIn={signedIn} />
      </div>
    </div>
  );
}
