import { useState } from 'react';
import cn from 'clsx';
import { Bug, ChartColumn, ChevronsLeft, Menu as MenuIcon, Settings, Shield, X } from 'lucide-react';
import { openUrl } from '@/os/api';
import { signOut, useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import css from './h1.module.css';
import { Mark } from './kit';
import type { ReactNode } from 'react';
import type { Program } from '../engine/bounty';

export type Go = (to: string) => void;

interface Entry {
  label: string;
  path: string;
}
const tree = (handle: string): { group: string; items: Entry[] }[] => [
  {
    group: 'Security page',
    items: [
      { label: 'Program guidelines', path: `/${handle}` },
      { label: 'Scope and rewards', path: `/${handle}/policy_scopes` },
      { label: 'Hacktivity', path: `/${handle}/hacktivity` },
      { label: 'Thanks', path: `/${handle}/thanks` }
    ]
  },
  { group: 'Dashboard', items: [{ label: 'Program metrics', path: `/${handle}/analytics` }] },
  { group: 'General settings', items: [{ label: 'Submissions', path: `/${handle}/submissions` }] },
  { group: 'Billing', items: [{ label: 'Payment method', path: `/${handle}/billing` }] },
  { group: 'Rewards', items: [{ label: 'Bounty table', path: `/${handle}/bounty_table` }] }
];

function Tree({ path, handle, go }: { path: string; handle: string; go: Go }): React.JSX.Element {
  const [shut, setShut] = useState<string[]>([]);
  return (
    <nav aria-label='Program' className='text-[15px]'>
      {tree(handle).map(({ group, items }, index) => {
        const open = !shut.includes(group);
        return (
          <div key={group} className={cn(index === 2 && 'mt-3 border-t border-[#c4c8d3] pt-3')}>
            <button
              type='button'
              aria-expanded={open}
              onClick={() => setShut(open ? [...shut, group] : shut.filter((g) => g !== group))}
              className='flex min-h-10 w-full items-center gap-2 px-2.5 text-left'
            >
              <i
                aria-hidden
                className={cn(
                  'size-0 border-y-4 border-l-[5px] border-y-transparent border-l-current',
                  open && 'rotate-90'
                )}
              />
              {group}
            </button>
            {open &&
              items.map((item) => (
                <button
                  key={item.path}
                  type='button'
                  aria-current={path === item.path ? 'page' : undefined}
                  onClick={() => go(item.path)}
                  className={cn(
                    'block min-h-9 w-full rounded-[4px] py-1 pr-2 pl-[45px] text-left',
                    path === item.path ? 'bg-[#e5e7ee] font-semibold text-(--pink)' : 'hover:bg-[#f1f2f6]'
                  )}
                >
                  {item.label}
                </button>
              ))}
          </div>
        );
      })}
    </nav>
  );
}

const RAIL = [
  {
    label: 'Security page',
    icon: Shield,
    to: (h: string) => `/${h}`,
    on: /^\/[^/]+(\/(policy_scopes|hacktivity|thanks))?$/
  },
  { label: 'Inbox', icon: Bug, to: () => '/bugs', on: /^\/(bugs|reports)/ },
  { label: 'Dashboard', icon: ChartColumn, to: (h: string) => `/${h}/analytics`, on: /analytics$/ },
  {
    label: 'Settings',
    icon: Settings,
    to: (h: string) => `/${h}/submissions`,
    on: /(submissions|billing|bounty_table)$/
  }
] as const;

const Rail = ({
  path,
  handle,
  go,
  wide
}: {
  path: string;
  handle: string;
  go: Go;
  wide?: boolean;
}): React.JSX.Element => (
  <div
    className={cn('bg-(--ink) text-white', wide ? 'flex' : 'flex w-[72px] shrink-0 flex-col items-center')}
  >
    {!wide && (
      <div className='mb-2.5 grid h-[62px] w-full place-items-center border-b border-white/15'>
        <Mark size={26} />
      </div>
    )}
    {RAIL.map(({ label, icon: Icon, to, on }) => {
      const active = on.test(path) && !(label === 'Security page' && path === '/bugs');
      return (
        <button
          key={label}
          type='button'
          title={label}
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          onClick={() => go(to(handle))}
          className={cn(
            'my-2 grid size-[54px] place-items-center rounded-full',
            wide && 'mx-auto',
            active ? 'bg-(--act)' : 'hover:bg-white/10'
          )}
        >
          <Icon size={22} strokeWidth={1.8} />
        </button>
      );
    })}
  </div>
);

export function Shell({
  path,
  program,
  go,
  side,
  children
}: {
  path: string;
  program: Program;
  go: Go;
  /** The tree of program pages. The inbox has none. */
  side?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const account = useAccount('hackerone');
  const [folded, setFolded] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const goAnd = (to: string): void => {
    setDrawer(false);
    go(to);
  };
  return (
    <div className='flex h-full'>
      <div className='hidden @3xl:flex'>
        <Rail path={path} handle={program.handle} go={go} />
      </div>
      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='flex h-[62px] shrink-0 items-center gap-2 border-b border-(--line) bg-white px-3 @3xl:px-4'>
          <button
            type='button'
            aria-label='Menu'
            onClick={() => setDrawer(true)}
            className='grid size-11 place-items-center @3xl:hidden'
          >
            <MenuIcon size={22} />
          </button>
          <span className='hidden @3xl:block'>
            <Avatar name={program.name} size={34} />
          </span>
          <button
            type='button'
            onClick={() => go(`/${program.handle}`)}
            className='min-w-0 truncate px-1 text-[16px]'
          >
            <span className='hidden @xl:inline'>
              {program.name} <span className='px-1.5 text-[#8a8d9f]'>/</span>{' '}
            </span>
            <b className='font-semibold'>{program.name} bug bounty</b>
          </button>
          <span className='ml-auto'>
            <Menu
              label='Account'
              trigger={
                <button type='button' aria-label='Account' className='grid size-11 place-items-center'>
                  <Avatar name={account?.displayName ?? ''} src={account?.avatarUrl} size={34} />
                </button>
              }
              items={[
                { label: 'Docs', onSelect: () => openUrl('https://docs.hackerone.com') },
                'divider',
                {
                  label: 'Sign out',
                  onSelect: () => {
                    signOut('hackerone');
                    go('/');
                  }
                }
              ]}
            />
          </span>
        </header>
        <div className='flex min-h-0 flex-1'>
          {side && (
            <aside
              className={cn(
                'hidden shrink-0 overflow-y-auto border-r border-(--line) px-2 py-3 @4xl:block',
                folded ? 'w-12' : 'w-[256px]'
              )}
            >
              <button
                type='button'
                aria-label={folded ? 'Show menu' : 'Hide menu'}
                onClick={() => setFolded(!folded)}
                className='ml-auto grid size-8 place-items-center'
              >
                <ChevronsLeft size={17} className={cn(folded && 'rotate-180')} />
              </button>
              {!folded && <Tree path={path} handle={program.handle} go={go} />}
            </aside>
          )}
          <main className='min-w-0 flex-1 overflow-y-auto'>{children}</main>
        </div>
      </div>
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Menu'
        placement='left'
        className={cn(css.root, 'h-full w-[290px] overflow-y-auto')}
      >
        <div className='flex h-[62px] items-center justify-between bg-(--ink) px-4 text-white'>
          <Mark size={26} />
          <button
            type='button'
            aria-label='Close'
            onClick={() => setDrawer(false)}
            className='grid size-11 place-items-center'
          >
            <X size={20} />
          </button>
        </div>
        <Rail path={path} handle={program.handle} go={goAnd} wide />
        <div className='p-2'>
          <Tree path={path} handle={program.handle} go={goAnd} />
        </div>
      </Dialog>
    </div>
  );
}
