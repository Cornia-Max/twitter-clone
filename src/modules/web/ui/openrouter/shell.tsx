import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ChartNoAxesColumn,
  CircleHelp,
  CreditCard,
  Key,
  LogOut,
  Menu as MenuIcon,
  MessageSquare,
  Search,
  X
} from 'lucide-react';
import { signOut, useAccount } from '@/world/accounts';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { fullName, useModels } from './engine/models';
import { SERVICE, useWallet } from './engine/state';
import { Button, focus, MakerLogo, Mark, spent, useTheme } from './kit';
import type { ReactNode } from 'react';
import type { Go } from './kit';

const LINKS = [
  ['Models', '/models'],
  ['Rankings', '/rankings'],
  ['Docs', '/docs/quickstart'],
  ['Chat', '/chat'],
  ['Pricing', '/pricing']
] as const;

function ModelSearch({ go, onClose }: { go: Go; onClose: () => void }): React.JSX.Element {
  const theme = useTheme();
  const { data = [] } = useModels();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = data
    .filter((m) => words.every((word) => `${fullName(m)} ${m.id}`.toLowerCase().includes(word)))
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, 8);
  const open = (id?: string): void => {
    if (!id) return;
    onClose();
    go(`/${id}`);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      placement='top'
      label='Search models'
      className={cn(
        theme,
        '@container w-full max-w-xl overflow-hidden rounded-xl border border-(--line) bg-(--page) shadow-2xl'
      )}
    >
      <div className='flex items-center gap-3 border-b border-(--line) px-4'>
        <Search size={17} className='text-(--muted)' />
        <input
          autoFocus
          value={query}
          aria-label='Search models'
          placeholder='Search models'
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') setActive(Math.min(found.length - 1, active + 1));
            else if (event.key === 'ArrowUp') setActive(Math.max(0, active - 1));
            else if (event.key === 'Enter') open(found[active]?.id);
            else return;
            event.preventDefault();
          }}
          className='h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--muted)'
        />
      </div>
      <ul className='p-2'>
        {found.map((m, i) => (
          <li key={m.id}>
            <button
              type='button'
              onClick={() => open(m.id)}
              onPointerMove={() => setActive(i)}
              className={cn(
                'flex h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm',
                i === active && 'bg-(--chosen)'
              )}
            >
              <MakerLogo author={m.id.split('/')[0]} name={m.vendor} size={22} />
              <span className='truncate'>{fullName(m)}</span>
            </button>
          </li>
        ))}
        {!found.length && <li className='px-3 py-6 text-center text-sm text-(--muted)'>No models found</li>}
      </ul>
    </Dialog>
  );
}

export function Shell({
  title,
  path,
  go,
  children,
  fixed
}: {
  title: string;
  path: string;
  go: Go;
  children: ReactNode;
  /** The page scrolls inside itself (chat, real pages). */
  fixed?: boolean;
}): React.JSX.Element {
  const theme = useTheme();
  const account = useAccount(SERVICE);
  const { left } = useWallet();
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && root.current?.offsetParent) {
        event.preventDefault();
        setSearching(true);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const visit = (to: string): void => {
    setOpen(false);
    go(to);
  };
  const here = `/${path.split(/[/?#]/)[1] ?? ''}`;
  const kbd =
    'grid h-5 min-w-5 place-items-center rounded bg-(--hover) px-1 text-[11px] font-(family-name:--mono) text-(--soft)';
  const personal = [
    { label: 'Activity', to: '/activity', icon: <ChartNoAxesColumn size={15} /> },
    { label: 'Keys', to: '/settings/keys', icon: <Key size={15} /> },
    { label: 'Credits', to: '/settings/credits', icon: <CreditCard size={15} /> },
    { label: 'Support', to: '/support', icon: <CircleHelp size={15} /> }
  ];
  return (
    <div
      ref={root}
      data-page-title={`${title} | OpenRouter`}
      className={cn(theme, '@container flex h-full flex-col bg-(--page) text-sm leading-[22px]')}
    >
      <header className='flex h-12 shrink-0 items-center gap-1 border-b border-(--line) px-4 @4xl:h-14 @4xl:px-6'>
        <button
          type='button'
          aria-label='OpenRouter'
          onClick={() => visit('/')}
          className={cn(focus, 'mr-3 flex items-center gap-1.5 rounded')}
        >
          <Mark size={30} />
          <span className='hidden font-(family-name:--head) text-[19px] font-semibold tracking-[-0.02em] @lg:block'>
            openrouter
          </span>
        </button>
        <button
          type='button'
          aria-label='Search'
          onClick={() => setSearching(true)}
          className={cn(
            focus,
            'ml-auto flex h-8 items-center gap-2 rounded-md px-2 text-(--muted) @4xl:mr-3 @4xl:ml-6 @4xl:w-48 @4xl:border @4xl:border-(--line) @4xl:bg-(--card) @4xl:px-3'
          )}
        >
          <Search size={16} className='text-(--ink) @4xl:text-(--muted)' />
          <span className='hidden flex-1 text-left @4xl:block'>Search</span>
          <span className='hidden gap-1 @4xl:flex'>
            <kbd className={kbd}>⌘</kbd>
            <kbd className={kbd}>K</kbd>
          </span>
        </button>
        <nav aria-label='Main' className='hidden items-center @4xl:flex'>
          {LINKS.map(([label, to]) => (
            <button
              key={to}
              type='button'
              aria-current={to.startsWith(here) && here !== '/' ? 'page' : undefined}
              onClick={() => visit(to)}
              className={cn(
                focus,
                'h-8 rounded-md px-2.5 text-(--soft) hover:text-(--ink) aria-[current=page]:text-(--ink)'
              )}
            >
              {label}
            </button>
          ))}
        </nav>
        <span className='flex items-center gap-1.5 @4xl:ml-auto'>
          {account ? (
            <>
              <Button className='hidden @lg:flex' onClick={() => visit('/settings/credits')} title='Credits'>
                {left > 0 ? spent(left) : 'Buy credits'}
              </Button>
              <Menu
                label='Account'
                align='end'
                className={cn(
                  theme,
                  'min-w-52 rounded-lg border border-(--line) bg-(--page) p-1 text-sm shadow-xl'
                )}
                itemClassName='rounded-md px-3 py-2 focus:bg-(--hover)'
                items={[
                  ...personal.map(({ label, to, icon }) => ({ label, icon, onSelect: () => visit(to) })),
                  {
                    label: 'Sign out',
                    description: account.email,
                    icon: <LogOut size={15} />,
                    onSelect: () => {
                      signOut(SERVICE);
                      visit('/');
                    }
                  }
                ]}
                trigger={
                  <button
                    type='button'
                    aria-label='Account'
                    className={cn(
                      focus,
                      'grid size-8 place-items-center rounded-full bg-(--chosen) font-semibold text-(--violet) uppercase'
                    )}
                  >
                    {account.displayName[0]}
                  </button>
                }
              />
            </>
          ) : (
            <>
              <Button className='hidden @lg:flex' onClick={() => visit('/sign-in')}>
                Sign in
              </Button>
              <Button look='primary' onClick={() => visit('/sign-up')}>
                Sign up
              </Button>
            </>
          )}
          <button
            type='button'
            aria-label='Menu'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn(focus, 'rounded-md p-1.5 @4xl:hidden')}
          >
            {open ? <X size={20} /> : <MenuIcon size={20} />}
          </button>
        </span>
      </header>
      {open && (
        <nav aria-label='Menu' className='grid shrink-0 border-b border-(--line) bg-(--page) p-2 @4xl:hidden'>
          {[
            ...LINKS.map(([label, to]) => ({ label, to })),
            ...(account ? personal : [{ label: 'Sign in', to: '/sign-in' }])
          ].map(({ label, to }) => (
            <button
              key={to}
              type='button'
              onClick={() => visit(to)}
              className={cn(
                focus,
                'h-11 rounded-md px-3 text-left text-[15px] font-medium hover:bg-(--hover)'
              )}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      <main className={cn('min-h-0 flex-1', fixed ? 'overflow-hidden' : 'overflow-y-auto')}>{children}</main>
      {searching && <ModelSearch go={go} onClose={() => setSearching(false)} />}
    </div>
  );
}

const SETTINGS = [
  ['Activity', '/activity', ChartNoAxesColumn],
  ['Keys', '/settings/keys', Key],
  ['Credits', '/settings/credits', CreditCard],
  ['Chat', '/chat', MessageSquare],
  ['Support', '/support', CircleHelp]
] as const;

/** Pages of an account: menu on the left, a row of tabs on a phone. */
export function AccountPage({
  title,
  text,
  side,
  path,
  go,
  children
}: {
  title: string;
  text?: string;
  side?: ReactNode;
  path: string;
  go: Go;
  children: ReactNode;
}): React.JSX.Element {
  const here = path.split(/[?#]/)[0];
  return (
    <div className='mx-auto max-w-6xl gap-10 px-4 py-6 @4xl:flex @4xl:px-6 @4xl:py-10'>
      <nav
        aria-label='Account'
        className='mb-6 flex shrink-0 gap-1 overflow-x-auto @4xl:mb-0 @4xl:w-48 @4xl:flex-col'
      >
        {SETTINGS.map(([label, to, Icon]) => (
          <button
            key={to}
            type='button'
            aria-current={here === to ? 'page' : undefined}
            onClick={() => go(to)}
            className={cn(
              focus,
              'flex h-9 shrink-0 items-center gap-2.5 rounded-md px-3 text-(--soft) hover:bg-(--hover) aria-[current=page]:bg-(--chosen) aria-[current=page]:font-medium aria-[current=page]:text-(--violet)'
            )}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </nav>
      <div className='min-w-0 flex-1'>
        <div className='mb-6 flex flex-wrap items-start justify-between gap-3'>
          <div>
            <h1 className='font-(family-name:--head) text-2xl font-semibold tracking-[-0.02em]'>{title}</h1>
            {text && <p className='mt-1 text-(--soft)'>{text}</p>}
          </div>
          {side}
        </div>
        <div className='grid gap-5'>{children}</div>
      </div>
    </div>
  );
}
