import cn from 'clsx';
import { ArrowRight, CircleHelp, FolderKanban, Info, LayoutDashboard, Settings, Table2 } from 'lucide-react';
import { openUrl } from '@/os/api';
import { signOut } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Menu } from '@/ui/menu';
import { entityOf, SERVICE, useMe } from '../engine/state';
import { Button, FOCUS, Mark, MENU, MENU_ITEM, MENU_LINE } from './kit';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type Go = (to: string, options?: { replace?: boolean }) => void;
export interface Crumb {
  label: string;
  to?: string;
}

export function Header({ crumbs, go }: { crumbs: Crumb[]; go: Go }): React.JSX.Element {
  const me = useMe();
  return (
    <header className='flex h-14 shrink-0 items-center gap-4 border-b border-(--w-line) bg-(--w-bar) px-4 @3xl:h-16 @3xl:gap-6'>
      <button
        type='button'
        aria-label='Home'
        className={cn('flex shrink-0 items-center gap-2 rounded', FOCUS)}
        onClick={() => go('/')}
      >
        <Mark className='h-[17px]' />
        <span className='text-xl font-bold text-(--w-strong)'>Forge</span>
      </button>
      <nav
        aria-label='Where you are'
        className='flex min-w-0 flex-1 items-center overflow-hidden text-sm whitespace-nowrap'
      >
        {crumbs.map(({ label, to }, i) => {
          const last = i === crumbs.length - 1;
          return (
            <span
              key={i}
              className={cn('flex min-w-0 items-center', !last && i < crumbs.length - 2 && '@max-3xl:hidden')}
            >
              {i > 0 && (
                <span className={cn('px-2 text-(--w-faint)', i === crumbs.length - 2 && '@max-3xl:hidden')}>
                  /
                </span>
              )}
              {to && !last ? (
                <button
                  type='button'
                  className={cn('truncate rounded hover:underline', FOCUS)}
                  onClick={() => go(to)}
                >
                  {label}
                </button>
              ) : (
                <span className={cn('truncate', last && 'font-bold text-(--w-strong)')}>{label}</span>
              )}
            </span>
          );
        })}
      </nav>
      <button
        type='button'
        aria-label='Documentation'
        title='Documentation'
        className={cn('grid size-8 place-items-center rounded-full', FOCUS)}
        onClick={() => openUrl('https://docs.wandb.ai/')}
      >
        <CircleHelp size={18} strokeWidth={1.6} />
      </button>
      {me ? (
        <Menu
          align='end'
          label='Account'
          className={MENU}
          itemClassName={MENU_ITEM}
          dividerClassName={MENU_LINE}
          trigger={
            <button
              type='button'
              aria-label={`Account of ${me.displayName}`}
              className={cn('rounded-full', FOCUS)}
            >
              <Avatar src={me.avatarUrl} name={me.displayName} size={32} />
            </button>
          }
          items={[
            { label: entityOf(me), description: me.email, onSelect: () => go('/') },
            'divider',
            { label: 'Projects', onSelect: () => go(`/${entityOf(me)}`) },
            { label: 'User settings', onSelect: () => go('/settings') },
            { label: 'API keys', onSelect: () => go('/authorize') },
            'divider',
            {
              label: 'Log out',
              onSelect: () => {
                signOut(SERVICE);
                go('/', { replace: true });
              }
            }
          ]}
        />
      ) : (
        <span className='flex items-center gap-3'>
          <button
            type='button'
            className={cn('rounded text-base @max-md:hidden', FOCUS)}
            onClick={() => go('/login')}
          >
            Log in
          </button>
          <Button tone='primary' className='h-6 px-1.5' onClick={() => go('/signup')}>
            Sign up <ArrowRight size={16} />
          </Button>
        </span>
      )}
    </header>
  );
}

export type ProjectTab = 'overview' | 'workspace' | 'table';
const TABS: { id: ProjectTab; label: string; icon: LucideIcon; path: string }[] = [
  { id: 'overview', label: 'Overview', icon: Info, path: '/overview' },
  { id: 'workspace', label: 'Workspace', icon: LayoutDashboard, path: '' },
  { id: 'table', label: 'Runs', icon: Table2, path: '/table' }
];

/** The strip of icons beside a project; below it on a phone. */
export function ProjectFrame({
  base,
  tab,
  go,
  children
}: {
  base: string;
  tab: ProjectTab | null;
  go: Go;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex min-h-0 flex-1 flex-col-reverse @3xl:flex-row'>
      <nav
        aria-label='Project'
        className='flex shrink-0 justify-around gap-2 border-(--w-line) bg-(--w-bar) py-1.5 @max-3xl:border-t @3xl:w-16 @3xl:flex-col @3xl:items-center @3xl:justify-start @3xl:border-r @3xl:py-3'
      >
        {TABS.map(({ id, label, icon: Icon, path }) => (
          <button
            key={id}
            type='button'
            title={label}
            aria-label={label}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => go(base + path)}
            className={cn(
              'flex items-center justify-center rounded-md @max-3xl:min-w-20 @max-3xl:flex-col @max-3xl:py-1 @3xl:size-8',
              tab === id ? 'bg-(--w-on) text-(--w-on-text)' : 'hover:bg-(--w-grey)',
              FOCUS
            )}
          >
            <Icon size={18} strokeWidth={1.7} />
            <span className='text-xs @3xl:hidden'>{label}</span>
          </button>
        ))}
      </nav>
      <main className='flex min-h-0 min-w-0 flex-1 flex-col'>{children}</main>
    </div>
  );
}

export const PersonalNav = ({
  at,
  go,
  entity
}: {
  at: 'home' | 'projects' | 'settings';
  go: Go;
  entity: string;
}): React.JSX.Element => (
  <nav
    aria-label='You'
    className='flex shrink-0 gap-1 border-(--w-line) bg-(--w-bar) p-3 @max-3xl:border-b @3xl:w-56 @3xl:flex-col @3xl:border-r @3xl:pt-5'
  >
    {(
      [
        ['home', 'Home', LayoutDashboard, '/'],
        ['projects', 'Projects', FolderKanban, `/${entity}`],
        ['settings', 'Settings', Settings, '/settings']
      ] as const
    ).map(([id, label, Icon, to]) => (
      <button
        key={id}
        type='button'
        aria-current={at === id ? 'page' : undefined}
        onClick={() => go(to)}
        className={cn(
          'flex h-9 items-center gap-2.5 rounded-md px-3 text-base',
          at === id ? 'bg-(--w-on) font-semibold text-(--w-on-text)' : 'hover:bg-(--w-grey)',
          FOCUS
        )}
      >
        <Icon size={18} strokeWidth={1.7} /> {label}
      </button>
    ))}
  </nav>
);
