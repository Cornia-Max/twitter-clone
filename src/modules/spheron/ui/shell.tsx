import { useState } from 'react';
import cn from 'clsx';
import {
  BadgeCheck,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cpu,
  HardDrive,
  History,
  Home,
  LogOut,
  Menu as MenuIcon,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  Users,
  Wallet,
  X
} from 'lucide-react';
import { openUrl } from '@/os/api';
import { signOut } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { DOCS, SERVICE, team, useMe } from '../engine/account';
import { support, unread } from '../engine/support';
import { useBalance } from './hooks';
import { IconButton, useMenuClass } from './kit/controls';
import { ServerIcon } from './kit/icons';
import { Mark } from './kit/logo';
import { css, look, toggleTheme, useTheme } from './kit/theme';
import { cash } from './labels';
import type { ReactNode } from 'react';

type Go = (to: string) => void;

const NAV: { group: string; items: { label: string; path: string; icon: ReactNode }[] }[] = [
  {
    group: 'Compute',
    items: [
      { label: 'Deploy GPUs', path: '/deploy', icon: <Home size={15} /> },
      { label: 'Create Volume', path: '/volumes/new', icon: <HardDrive size={15} /> }
    ]
  },
  {
    group: 'Manage',
    items: [
      { label: 'Instances', path: '/instances', icon: <ServerIcon size={14} /> },
      { label: 'Volumes', path: '/volumes', icon: <Cpu size={15} /> }
    ]
  },
  {
    group: 'Account',
    items: [
      { label: 'Billing', path: '/billing', icon: <Wallet size={15} /> },
      { label: 'Business', path: '/verification', icon: <BadgeCheck size={15} /> },
      { label: 'Team', path: '/team', icon: <Users size={15} /> },
      { label: 'Settings', path: '/settings', icon: <Settings size={15} /> }
    ]
  }
];
const isAt = (path: string, item: string): boolean =>
  item === '/deploy'
    ? path === '/' || path.startsWith('/deploy')
    : item === '/volumes'
      ? path === item
      : path.startsWith(item);

function Nav({ path, go, narrow }: { path: string; go: Go; narrow?: boolean }): React.JSX.Element {
  return (
    <nav aria-label='Console' className='grid gap-5 px-3 py-4'>
      {NAV.map(({ group, items }) => (
        <div key={group} className='grid gap-0.5'>
          {!narrow && (
            <p className='px-3 pb-1.5 font-mono text-[10px] tracking-[0.17em] text-(--faint) uppercase'>
              {group}
            </p>
          )}
          {items.map((item) => {
            const active = isAt(path, item.path);
            return (
              <button
                key={item.path}
                type='button'
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                title={narrow ? item.label : undefined}
                onClick={() => go(item.path)}
                className={cn(
                  'flex h-9 cursor-pointer items-center gap-3 px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-(--ink) focus-visible:ring-inset',
                  narrow && 'justify-center px-0',
                  active
                    ? cn(css.blue, 'text-white')
                    : 'text-(--muted) hover:bg-(--raised)/60 hover:text-(--ink)'
                )}
              >
                {item.icon}
                {!narrow && <span className='flex-1 text-left'>{item.label}</span>}
                {active && !narrow && <ChevronRight aria-hidden size={14} />}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

const Tools = ({ narrow, inDrawer }: { narrow?: boolean; inDrawer?: boolean }): React.JSX.Element => {
  const theme = look.use((s) => s.theme);
  const plain = 'border-transparent bg-transparent text-(--muted) hover:text-(--ink)';
  return (
    <div className={cn('mt-auto flex gap-1 border-t border-(--hair) p-3', narrow && 'flex-col items-center')}>
      <IconButton label='API Docs' className={plain} onClick={() => openUrl(`${DOCS}/api-reference`)}>
        <BookOpen size={16} />
      </IconButton>
      <IconButton label='Changelog' className={plain} onClick={() => openUrl(`${DOCS}/changelog`)}>
        <History size={16} />
      </IconButton>
      <IconButton
        label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className={plain}
        onClick={toggleTheme}
      >
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </IconButton>
      {!inDrawer && (
        <IconButton
          label={narrow ? 'Expand' : 'Collapse'}
          className={cn(plain, !narrow && 'ml-auto')}
          onClick={() => look.set((s) => void (s.narrow = !s.narrow))}
        >
          {narrow ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </IconButton>
      )}
    </div>
  );
};

const Logo = ({ narrow }: { narrow?: boolean }): React.JSX.Element => (
  <span className='flex items-center gap-2.5'>
    <Mark className='h-6 shrink-0' />
    {!narrow && (
      <span className='grid text-left'>
        <span className='font-mono text-[15px] leading-[18px] font-bold tracking-wide whitespace-nowrap'>
          Spheron AI
        </span>
        <span className='text-[9.5px] leading-3 whitespace-nowrap text-(--muted)'>
          GPU Cloud Infrastructure
        </span>
      </span>
    )}
  </span>
);

function Credits({ go }: { go: Go }): React.JSX.Element {
  const { balanceCents } = useBalance();
  const low = balanceCents < 100;
  return (
    <button
      type='button'
      onClick={() => go('/billing')}
      className={cn(
        'flex h-8 shrink-0 cursor-pointer items-center gap-2 border px-2.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-(--ink)',
        low ? 'border-[#f0883e]/50 text-(--warn)' : 'border-(--good)/40 text-(--good)'
      )}
    >
      <span aria-hidden className={cn('size-1.5 rounded-full', low ? 'bg-(--warn)' : 'bg-(--good)')} />
      {cash(balanceCents)}
      <span className='hidden @md:inline'>credits</span>
    </button>
  );
}

function TeamChip({ go }: { go: Go }): React.JSX.Element {
  const { name, members } = team.use((s) => s);
  const menu = useMenuClass();
  return (
    <Menu
      {...menu}
      align='start'
      label='Team'
      items={[
        {
          label: name,
          description: `${members.length} ${members.length === 1 ? 'member' : 'members'}`,
          checked: true,
          onSelect: () => go('/team')
        },
        'divider',
        { label: 'Manage team', icon: <Users size={14} />, onSelect: () => go('/team') }
      ]}
      trigger={
        <button
          type='button'
          aria-label={`Team ${name}`}
          className='flex min-w-0 cursor-pointer items-center gap-2.5 px-1 outline-none focus-visible:ring-2 focus-visible:ring-(--ink)'
        >
          <span className='grid size-7 shrink-0 place-items-center bg-(--accent) font-mono text-xs text-white'>
            {name[0]?.toUpperCase()}
          </span>
          <span className='hidden max-w-40 truncate text-[13px] font-medium @sm:block'>{name}</span>
          <ChevronDown aria-hidden size={14} className='shrink-0 text-(--muted)' />
        </button>
      }
    />
  );
}

function Account({ go }: { go: Go }): React.JSX.Element | null {
  const account = useMe();
  const menu = useMenuClass();
  if (!account) return null;
  return (
    <Menu
      {...menu}
      label='Account'
      items={[
        {
          label: account.displayName,
          description: account.email,
          onSelect: () => go('/settings/profile')
        },
        'divider',
        { label: 'Settings', icon: <Settings size={14} />, onSelect: () => go('/settings/profile') },
        { label: 'Billing', icon: <Wallet size={14} />, onSelect: () => go('/billing') },
        'divider',
        { label: 'Sign out', icon: <LogOut size={14} />, onSelect: () => signOut(SERVICE) }
      ]}
      trigger={
        <button
          type='button'
          aria-label={`Account of ${account.displayName}`}
          className='flex cursor-pointer items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-(--ink)'
        >
          <Avatar name={account.displayName} src={account.avatarUrl} size={30} />
          <span className='hidden text-left @5xl:grid'>
            <span className='max-w-44 truncate text-xs font-medium'>{account.displayName}</span>
            <span className='max-w-44 truncate text-[11px] text-(--muted)'>{account.email}</span>
          </span>
          <ChevronDown aria-hidden size={14} className='hidden text-(--muted) @5xl:block' />
        </button>
      }
    />
  );
}

/** Intercom's round button. */
function ChatBubble({ onOpen }: { onOpen: () => void }): React.JSX.Element {
  const waiting = support.use(unread);
  return (
    <button
      type='button'
      aria-label={waiting ? `Open support chat, ${waiting} unread` : 'Open support chat'}
      onClick={onOpen}
      className='absolute right-4 bottom-4 z-20 grid size-12 cursor-pointer place-items-center rounded-full bg-(--accent) text-white shadow-[0_2px_12px_rgb(0_0_0/0.4)] transition-transform outline-none hover:scale-105 focus-visible:ring-2 focus-visible:ring-white'
    >
      <svg aria-hidden viewBox='0 0 28 32' width='22' height='25' fill='currentColor'>
        <path d='M28 32s-4.714-1.855-8.527-3.340H3.437C1.540 28.660 0 27.026 0 25.013V3.644C0 1.633 1.540 0 3.437 0h21.125c1.898 0 3.437 1.632 3.437 3.645v18.404H28V32zm-4.139-11.982a.880.880 0 0 0-1.292-.105c-.030.026-3.015 2.681-8.570 2.681-5.486 0-8.517-2.636-8.571-2.684a.880.880 0 0 0-1.290.107 1.010 1.010 0 0 0-.219.708.992.992 0 0 0 .318.664c.142.128 3.537 3.150 9.762 3.150 6.226 0 9.621-3.022 9.763-3.150a.992.992 0 0 0 .317-.664 1.010 1.010 0 0 0-.218-.707z' />
      </svg>
      {waiting > 0 && (
        <span className='absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-red-600 text-[11px] font-semibold'>
          {waiting}
        </span>
      )}
    </button>
  );
}

export function Shell({
  path,
  go,
  onChat,
  children
}: {
  path: string;
  go: Go;
  /** Missing while the chat is open. */
  onChat?: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const theme = useTheme();
  const narrow = look.use((s) => s.narrow);
  const [drawer, setDrawer] = useState(false);
  return (
    <div className={cn(theme, '@container relative h-full bg-(--page) font-sans')}>
      <div className='flex h-full'>
        <aside
          className={cn(
            'hidden shrink-0 flex-col overflow-y-auto border-r border-(--hair) @5xl:flex',
            narrow ? 'w-16' : 'w-[218px]'
          )}
        >
          <button
            type='button'
            aria-label='Spheron AI'
            onClick={() => go('/deploy')}
            className={cn(
              'flex h-16 shrink-0 cursor-pointer items-center border-b border-(--hair) outline-none focus-visible:bg-(--raised)',
              narrow ? 'justify-center' : 'px-5'
            )}
          >
            <Logo narrow={narrow} />
          </button>
          <Nav path={path} go={go} narrow={narrow} />
          <Tools narrow={narrow} />
        </aside>
        <div className='flex min-w-0 flex-1 flex-col'>
          <header className='flex h-14 shrink-0 items-center gap-2.5 border-b border-(--hair) px-3 @5xl:h-16 @5xl:px-[26px]'>
            <IconButton
              label='Open menu'
              className='border-transparent bg-transparent @5xl:hidden'
              onClick={() => setDrawer(true)}
            >
              <MenuIcon size={18} />
            </IconButton>
            <button
              type='button'
              aria-label='Spheron AI'
              onClick={() => go('/deploy')}
              className='mr-1 cursor-pointer outline-none @5xl:hidden'
            >
              <Mark className='h-6' />
            </button>
            <TeamChip go={go} />
            <span className='flex-1' />
            <Credits go={go} />
            <button
              type='button'
              onClick={() => go('/billing')}
              className={cn(
                css.blue,
                'hidden h-8 cursor-pointer items-center gap-2 px-4 text-xs font-semibold text-white outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-(--ink) @2xl:flex'
              )}
            >
              <Wallet size={14} /> Deposit
            </button>
            <Account go={go} />
          </header>
          <main key={path.split('?')[0]} className='min-h-0 flex-1 overflow-y-auto'>
            <div className='mx-auto max-w-[1270px] px-4 pt-6 pb-24 @3xl:px-[26px] @3xl:pt-8'>{children}</div>
          </main>
        </div>
      </div>
      {onChat && <ChatBubble onOpen={onChat} />}
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Navigation'
        placement='left'
        backdropClassName='bg-black/70'
        className={cn(theme, 'flex w-[264px] flex-col border-r border-(--hair) bg-(--page) font-sans')}
      >
        <div className='flex h-14 shrink-0 items-center justify-between border-b border-(--hair) pr-3 pl-5'>
          <Logo />
          <IconButton label='Close menu' className='border-transparent' onClick={() => setDrawer(false)}>
            <X size={17} />
          </IconButton>
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <Nav
            path={path}
            go={(to) => {
              setDrawer(false);
              go(to);
            }}
          />
        </div>
        <Tools inDrawer />
      </Dialog>
    </div>
  );
}
