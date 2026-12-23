import { useEffect, useState } from 'react';
import cn from 'clsx';
import { signOut, useAccount } from '@/world/accounts';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { isPro, lockOf, myOrgs, SERVICE, useMe } from '../engine/me';
import { isConfirmed, sendConfirmation } from '../engine/account';
import { hub } from '../engine/state';
import { A, btn, Drop, Face, HubLogo, Icon, inputAlt, link, soft, useNav, wrap } from './kit';
import { SearchDialog } from './search';
import type { ReactNode } from 'react';
import type { IconName } from '../data/icons';

type Entry = [label: string, to: string, icon: IconName];

export const NAV: [...Entry, string, string][] = [
  ['Models', '/models', 'models', 'hover:text-indigo-700', 'group-hover:text-indigo-500'],
  ['Datasets', '/datasets', 'datasets', 'hover:text-red-700', 'group-hover:text-red-500'],
  ['Spaces', '/spaces', 'spaces', 'hover:text-blue-700', 'group-hover:text-blue-500'],
  ['Buckets', '/storage', 'buckets', 'hover:text-blue-700 hidden @7xl:block', 'group-hover:text-blue-500'],
  ['Docs', '/docs', 'docs', 'hover:text-yellow-700', 'group-hover:text-yellow-500'],
  [
    'Enterprise',
    '/enterprise',
    'enterprise',
    'hover:text-black dark:hover:text-white hidden @min-[1536px]:block',
    'group-hover:text-black dark:group-hover:text-white'
  ]
];

const MORE: [string, Entry[]][] = [
  [
    'Website',
    [
      ['Tasks', '/tasks', 'tasks'],
      ['HuggingChat', '/chat', 'chat'],
      ['Container Repos', '/containers', 'docs'],
      ['Kernels', '/kernels', 'params'],
      ['Collections', '/collections', 'collections'],
      ['Organizations', '/organizations', 'orgs']
    ]
  ],
  [
    'Community',
    [
      ['Blog', '/blog', 'blog'],
      ['Posts', '/posts', 'posts'],
      ['Daily Papers', '/papers', 'papers'],
      ['Hardware', '/hardware', 'hardware'],
      ['Learn', '/learn', 'learn'],
      ['Discord', '/join/discord', 'discord'],
      ['Forum', 'https://discuss.huggingface.co/', 'forum'],
      ['GitHub', 'https://github.com/huggingface', 'github']
    ]
  ],
  [
    'Solutions',
    [
      ['Team & Enterprise', '/enterprise', 'enterprise'],
      ['Hugging Face PRO', '/pro', 'pro'],
      ['Enterprise Support', '/support', 'support'],
      ['Inference Providers', '/inference/models', 'inference'],
      ['Inference Endpoints', 'https://endpoints.huggingface.co', 'endpoints'],
      ['Storage Buckets', '/storage', 'buckets']
    ]
  ]
];

const row =
  'flex w-full cursor-pointer items-center px-4 py-1.5 text-left leading-tight whitespace-nowrap hover:bg-gray-50 dark:hover:bg-gray-800';
const heading = 'px-4 pt-1.5 pb-0.5 text-[0.825rem] leading-tight text-gray-400';
const group = 'border-b border-gray-100 py-1 last:border-b-0 dark:border-gray-800';

const Links = ({ entries, close }: { entries: Entry[]; close: () => void }): React.JSX.Element => (
  <>
    {entries.map(([label, to, icon]) => (
      <A key={label} to={to} onClick={close} className={cn(row, 'hover:underline')}>
        <Icon name={icon} className='mr-1.5 text-gray-400' />
        <span className='truncate'>{label}</span>
      </A>
    ))}
  </>
);

/** What the menu behind the avatar holds, and the left column of the signed-in home page. */
export function AccountLinks({ close = () => undefined }: { close?: () => void }): React.JSX.Element | null {
  const account = useMe();
  const { unread } = hub.use();
  const { navigate } = useNav();
  if (!account) return null;
  const waiting = unread.filter(({ read }) => !read).length;
  return (
    <>
      <div className={group}>
        <p className={heading}>Profile</p>
        <A to={`/${account.username}`} onClick={close} className={row}>
          <Face src={account.avatarUrl} name={account.username} className='mr-1.5' />
          <span className='truncate'>{account.username}</span>
        </A>
        <A to='/notifications' onClick={close} className={row}>
          <Icon name='community' className='mr-1.5 text-gray-400' />
          Inbox ({waiting})
        </A>
        <A to='/settings/profile' onClick={close} className={row}>
          <Icon name='settings' className='mr-1.5 text-gray-400' />
          Settings
        </A>
        <A to='/settings/tokens' onClick={close} className={row}>
          <Icon name='license' className='mr-1.5 text-gray-400' />
          Access Tokens
        </A>
        <A to='/settings/billing' onClick={close} className={row}>
          <Icon name='pro' className='mr-1.5 text-gray-400' />
          Billing
        </A>
        {!isPro() && (
          <A to='/pro' onClick={close} className={row}>
            <Icon name='get-pro' className='mr-1.5' />
            Get PRO
          </A>
        )}
      </div>
      <div className={group}>
        <p className={heading}>Organizations</p>
        {myOrgs(account).map((org) => (
          <A key={org.name} to={`/${org.name}`} onClick={close} className={row}>
            <Face src={org.avatarUrl} name={org.name} org className='mr-1.5' />
            <span className='truncate'>{org.fullName}</span>
          </A>
        ))}
        <A to='/organizations/new' onClick={close} className={row}>
          <Icon name='new' className='mr-1.5 text-gray-400' />
          Create New
        </A>
      </div>
      <div className={group}>
        <p className={heading}>Resources</p>
        <Links
          close={close}
          entries={[
            ['Hub guide', '/docs/hub', 'docs'],
            ['Transformers doc', '/docs/transformers', 'docs'],
            ['Forum', 'https://discuss.huggingface.co/', 'forum'],
            ['Tasks', '/tasks', 'tasks'],
            ['Learn', '/learn', 'learn']
          ]}
        />
      </div>
      <div className={group}>
        <button
          type='button'
          className={row}
          onClick={() => {
            signOut(SERVICE);
            close();
            navigate('/');
          }}
        >
          Sign Out
        </button>
      </div>
    </>
  );
}

export const CREATE: Entry[] = [
  ['New Model', '/new', 'models'],
  ['New Dataset', '/new-dataset', 'datasets'],
  ['New Space', '/new-space', 'spaces']
];

export function Header(): React.JSX.Element {
  const account = useMe();
  const { unread } = hub.use();
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const waiting = unread.some(({ read }) => !read);
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setSearching(true);
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
  return (
    <header className={cn('border-b bg-white dark:bg-[#0b0f19]', soft)}>
      <div className={cn(wrap, 'flex h-16 items-center')}>
        <div className='flex min-w-0 flex-1 items-center'>
          <A to='/' aria-label='Hugging Face' className='mr-5 flex flex-none items-center @5xl:mr-6'>
            <HubLogo className='@3xl:mr-2' />
            <span className='hidden text-lg font-bold whitespace-nowrap @3xl:block'>Hugging Face</span>
          </A>
          <div className='mr-2 min-w-0 flex-1 @2xl:mr-4 @5xl:max-w-sm @7xl:mr-6'>
            <button
              type='button'
              onClick={() => setSearching(true)}
              className={cn(
                inputAlt,
                'flex h-9 w-full cursor-text items-center gap-2 text-left text-gray-400 hover:border-gray-300 dark:hover:border-gray-700'
              )}
            >
              <Icon name='search' />
              <span className='truncate'>Search models, datasets, users...</span>
              <kbd className='ml-auto hidden flex-none rounded-sm bg-gray-100 px-1.5 font-plex-mono text-xs @3xl:block dark:bg-gray-800 dark:text-gray-500'>
                Ctrl K
              </kbd>
            </button>
          </div>
          <button
            type='button'
            aria-label='Menu'
            onClick={() => setOpen(true)}
            className='flex h-6 w-8 flex-none cursor-pointer items-center justify-center text-xl @5xl:hidden'
          >
            <Icon name='menu' />
          </button>
        </div>
        <nav className='ml-auto hidden @5xl:block'>
          <ul className='flex items-center gap-x-1 @min-[1536px]:gap-x-2'>
            {NAV.map(([label, to, icon, look, tint]) => (
              <li key={label} className={look}>
                <A
                  to={to}
                  className='group flex items-center px-2 py-0.5 dark:text-gray-300 dark:hover:text-gray-100'
                >
                  <Icon name={icon} className={cn('mr-1.5 text-gray-400', tint)} />
                  {label}
                </A>
              </li>
            ))}
            <li>
              <A
                to='/pricing'
                className='flex items-center px-2 py-0.5 dark:text-gray-300 dark:hover:text-gray-100'
              >
                Pricing
              </A>
            </li>
            <li>
              <Drop
                label='More'
                align='end'
                className='w-52 py-0'
                trigger={
                  <button
                    type='button'
                    aria-label='More'
                    className='flex cursor-pointer items-center px-2 py-0.5'
                  >
                    <Icon name='more-nav' className='w-5 text-gray-500 dark:text-gray-300' />
                  </button>
                }
              >
                {(close) =>
                  MORE.map(([title, entries]) => (
                    <div key={title} className={group}>
                      <p className={heading}>{title}</p>
                      <Links entries={entries} close={close} />
                    </div>
                  ))
                }
              </Drop>
            </li>
            <li>
              <hr className='h-5 w-0.5 border-none bg-gray-100 dark:bg-gray-800' />
            </li>
            {account ? (
              <li>
                <Drop
                  label='Account'
                  align='end'
                  className='w-60 py-0'
                  trigger={
                    <button
                      type='button'
                      aria-label='Account'
                      className='relative ml-2 flex cursor-pointer items-center'
                    >
                      <Face src={account.avatarUrl} name={account.username} size={28} />
                      {waiting && (
                        <span className='absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-500 ring-2 ring-white dark:ring-gray-950' />
                      )}
                    </button>
                  }
                >
                  {(close) => (
                    <>
                      <div className={group}>
                        <p className={heading}>Create</p>
                        <Links entries={CREATE} close={close} />
                      </div>
                      <AccountLinks close={close} />
                    </>
                  )}
                </Drop>
              </li>
            ) : (
              <>
                <li>
                  <A
                    to='/login'
                    className='block px-2 py-0.5 whitespace-nowrap hover:text-gray-500 dark:text-gray-300 dark:hover:text-gray-100'
                  >
                    Log In
                  </A>
                </li>
                <li>
                  <A
                    to='/join'
                    className='whitespace-nowrap rounded-full border border-transparent bg-gray-900 px-3 py-1 leading-none text-white hover:border-black hover:bg-white hover:text-black dark:border-gray-800'
                  >
                    Sign Up
                  </A>
                </li>
              </>
            )}
          </ul>
        </nav>
      </div>
      <Confirm />
      <SearchDialog open={searching} onClose={() => setSearching(false)} />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        label='Menu'
        placement='right'
        className='h-full w-72 overflow-y-auto bg-white font-source text-gray-800 dark:bg-[#0b0f19] dark:text-gray-300'
      >
        <div className='flex h-16 items-center justify-between px-4'>
          <span className='flex items-center gap-2 text-lg font-bold'>
            <HubLogo /> Hugging Face
          </span>
          <button
            type='button'
            aria-label='Close'
            onClick={() => setOpen(false)}
            className='cursor-pointer p-2'
          >
            <Icon name='close' />
          </button>
        </div>
        {!account && (
          <div className='flex gap-2 px-4 pb-3'>
            <A to='/login' onClick={() => setOpen(false)} className={cn(btn, 'flex-1')}>
              Log In
            </A>
            <A
              to='/join'
              onClick={() => setOpen(false)}
              className='flex-1 rounded-lg bg-gray-900 px-3 py-1 text-center text-white dark:bg-white dark:text-black'
            >
              Sign Up
            </A>
          </div>
        )}
        <div className={group}>
          <Links
            entries={[
              ...NAV.map(([label, to, icon]): Entry => [label, to, icon]),
              ['Pricing', '/pricing', 'pro']
            ]}
            close={() => setOpen(false)}
          />
        </div>
        {account && (
          <>
            <div className={group}>
              <p className={heading}>Create</p>
              <Links entries={CREATE} close={() => setOpen(false)} />
            </div>
            <AccountLinks close={() => setOpen(false)} />
          </>
        )}
        {MORE.map(([title, entries]) => (
          <div key={title} className={group}>
            <p className={heading}>{title}</p>
            <Links entries={entries} close={() => setOpen(false)} />
          </div>
        ))}
      </Dialog>
    </header>
  );
}

function Confirm(): React.JSX.Element | null {
  const account = useAccount(SERVICE);
  const locked = lockOf(account);
  if (locked)
    return (
      <p className='border-t border-red-100 bg-red-50 px-4 py-2 text-center text-sm text-red-900 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200'>
        Your account is locked. {locked} Write to website@huggingface.co if you think this is a mistake.
      </p>
    );
  if (!account || isConfirmed(account)) return null;
  return (
    <p className='border-t border-yellow-100 bg-yellow-50 px-4 py-2 text-center text-sm text-yellow-900 dark:border-yellow-900/40 dark:bg-yellow-950/40 dark:text-yellow-200'>
      We sent a confirmation link to {account.email}. Confirm your email address to create repositories and
      take part in discussions.{' '}
      <button
        type='button'
        className={cn(link, 'cursor-pointer')}
        onClick={() => {
          sendConfirmation();
          toast('Confirmation email sent');
        }}
      >
        Send it again
      </button>
    </p>
  );
}

const FOOTER: [string, [string, string][]][] = [
  [
    'Website',
    [
      ['Models', '/models'],
      ['Datasets', '/datasets'],
      ['Spaces', '/spaces'],
      ['Changelog', '/changelog'],
      ['Inference Endpoints', 'https://endpoints.huggingface.co'],
      ['HuggingChat', '/chat']
    ]
  ],
  [
    'Company',
    [
      ['About', '/huggingface'],
      ['Brand assets', '/brand'],
      ['Terms of service', '/terms-of-service'],
      ['Privacy', '/privacy'],
      ['Careers', 'https://apply.workable.com/huggingface/']
    ]
  ],
  [
    'Resources',
    [
      ['Learn', '/learn'],
      ['Documentation', '/docs'],
      ['Blog', '/blog'],
      ['Forum', 'https://discuss.huggingface.co/'],
      ['Service Status', 'https://status.huggingface.co/']
    ]
  ],
  [
    'Social',
    [
      ['GitHub', 'https://github.com/huggingface'],
      ['Twitter', 'https://x.com/huggingface'],
      ['LinkedIn', 'https://www.linkedin.com/company/huggingface/'],
      ['Discord', '/join/discord']
    ]
  ]
];

export const Footer = (): React.JSX.Element => (
  <footer className={cn('border-t', soft)}>
    <div className={cn(wrap, 'pt-12 pb-24')}>
      <div className='grid gap-8 @2xl:grid-cols-2 @3xl:grid-cols-5'>
        <div className='@2xl:col-span-2 @3xl:col-span-1'>
          <span className='inline-flex items-center rounded-full border border-gray-100 py-1 pr-2.5 pl-2 text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400'>
            <Icon name='theme' className='mr-1.5' />
            System theme
          </span>
        </div>
        {FOOTER.map(([title, links]) => (
          <div key={title}>
            <h2 className='mb-4 text-lg font-semibold'>{title}</h2>
            <ul className='space-y-1 text-gray-600 @3xl:space-y-2 dark:text-gray-400'>
              {links.map(([label, to]) => (
                <li key={label}>
                  <A to={to} className='hover:underline'>
                    {label}
                  </A>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  </footer>
);

/** The bottom bar long tools pages have instead of the footer. */
export const SmallFooter = (): React.JSX.Element => (
  <footer className={cn('border-t py-4', soft)}>
    <nav className={cn(wrap, 'flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-gray-500')}>
      <span className='flex items-center gap-1.5'>
        <Icon name='theme' /> System theme
      </span>
      {[
        ['TOS', '/terms-of-service'],
        ['Privacy', '/privacy'],
        ['About', '/huggingface'],
        ['Careers', 'https://apply.workable.com/huggingface/']
      ].map(([label, to]) => (
        <A key={label} to={to} className='hover:text-gray-900 dark:hover:text-gray-300'>
          {label}
        </A>
      ))}
      <A to='/' aria-label='Hugging Face' className='mx-auto'>
        <HubLogo size={24} />
      </A>
      {[
        ['Models', '/models'],
        ['Datasets', '/datasets'],
        ['Spaces', '/spaces'],
        ['Pricing', '/pricing'],
        ['Docs', '/docs']
      ].map(([label, to]) => (
        <A key={label} to={to} className='hover:text-gray-900 dark:hover:text-gray-300'>
          {label}
        </A>
      ))}
    </nav>
  </footer>
);

export const Page = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => <main className={cn(wrap, 'flex-1 pt-8 pb-16', className)}>{children}</main>;

export const NotFound = ({
  text = 'Sorry, we can’t find the page you are looking for.'
}: {
  text?: string;
}): React.JSX.Element => (
  <main className='flex flex-1 flex-col items-center justify-center px-4 py-24 text-center'>
    <img
      src='https://huggingface.co/front/assets/huggingface_logo.svg'
      alt=''
      className='mb-6 w-28 grayscale-30'
    />
    <h1 className='text-5xl font-semibold'>404</h1>
    <p className='mt-4 max-w-lg text-lg text-gray-500'>{text}</p>
  </main>
);
