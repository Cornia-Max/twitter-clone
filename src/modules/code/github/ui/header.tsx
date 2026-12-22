import { useState } from 'react';
import cn from 'clsx';
import { signOut } from '@/world/accounts';
import { SERVICE, useMe } from '../engine/account';
import { github, inbox } from '../engine/state';
import { myRepos } from '../engine/repos';
import { fullNameOf } from '../engine/state';
import { A, usePage } from './context';
import { Icon } from './icon';
import { Dropdown, Face, IconButton, MENU_ITEM } from './kit';
import { Dialog } from '@/ui/dialog';
import type { ReactNode } from 'react';
import type { IconName } from './icon';

export function SearchBox({ dark, className }: { dark?: boolean; className?: string }): React.JSX.Element {
  const { navigate, path } = usePage();
  const given = path.startsWith('/search') ? (new URLSearchParams(path.split('?')[1]).get('q') ?? '') : '';
  const [text, setText] = useState(given);
  return (
    <form
      role='search'
      className={cn(
        'flex h-8 items-center gap-2 rounded-md border px-2.5 text-sm focus-within:ring-1 focus-within:ring-(--c-link)',
        dark ? 'border-[#3d444d] text-white' : 'border-(--c-line) text-(--c-fg2)',
        className
      )}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) navigate(`/search?q=${encodeURIComponent(text.trim())}`);
      }}
    >
      <Icon name='search' />
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder='Search or jump to…'
        aria-label='Search or jump to'
        className={cn(
          'w-full min-w-0 bg-transparent outline-none',
          dark ? 'placeholder:text-[#9198a1]' : 'text-(--c-fg) placeholder:text-(--c-fg2)'
        )}
      />
    </form>
  );
}

function SignedOut(): React.JSX.Element {
  return (
    <header className='flex min-h-[68px] shrink-0 items-center gap-3 bg-black px-4 text-white'>
      <A to='/' aria-label='Homepage' className='shrink-0'>
        <Icon name='mark-github' size={32} />
      </A>
      <nav className='hidden items-center gap-1 text-sm @3xl:flex'>
        {[
          ['Explore', '/explore'],
          ['Trending', '/trending'],
          ['Topics', '/topics']
        ].map(([label, to]) => (
          <A key={to} to={to} className='rounded-md px-3 py-1.5 hover:text-white/70'>
            {label}
          </A>
        ))}
      </nav>
      <SearchBox dark className='ml-auto hidden w-56 @3xl:flex' />
      <A to='/search' aria-label='Search' className='ml-auto p-2 @3xl:hidden'>
        <Icon name='search' size={20} />
      </A>
      <A to='/login' className='shrink-0 rounded-md px-2 py-1.5 text-sm hover:text-white/70'>
        Sign in
      </A>
      <A
        to='/signup'
        className='shrink-0 rounded-md border border-white px-3 py-1.5 text-sm font-medium hover:bg-white/10'
      >
        Sign up
      </A>
    </header>
  );
}

const NAV: { icon: IconName; label: string; to: string }[] = [
  { icon: 'home', label: 'Home', to: '/' },
  { icon: 'issue-opened', label: 'Issues', to: '/issues' },
  { icon: 'git-pull-request', label: 'Pull requests', to: '/pulls' },
  { icon: 'repo', label: 'Repositories', to: '/repositories' },
  { icon: 'telescope', label: 'Explore', to: '/explore' },
  { icon: 'flame', label: 'Trending', to: '/trending' }
];

function Drawer({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const account = useMe();
  github.use((s) => ({ repos: s.repos }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Navigation'
      placement='left'
      className='h-full w-80 max-w-[85%] overflow-y-auto rounded-r-xl border-r border-(--c-line) bg-(--c-bg) p-4 text-sm text-(--c-fg)'
    >
      <div className='mb-3 flex items-center justify-between'>
        <Icon name='mark-github' size={32} />
        <IconButton icon='x' label='Close' onClick={onClose} />
      </div>
      <nav>
        {NAV.map(({ icon, label, to }) => (
          <A key={to} to={to} onClick={onClose} className={MENU_ITEM}>
            <Icon name={icon} className='text-(--c-fg2)' /> {label}
          </A>
        ))}
      </nav>
      <hr className='my-3 border-(--c-line-soft)' />
      <h3 className='px-2 pb-1 text-xs font-semibold text-(--c-fg2)'>Repositories</h3>
      {myRepos(account)
        .slice(0, 8)
        .map((repo) => (
          <A key={repo.key} to={`/${fullNameOf(repo)}`} onClick={onClose} className={MENU_ITEM}>
            <Icon name={repo.private ? 'lock' : 'repo'} className='text-(--c-fg2)' />
            <span className='truncate'>{fullNameOf(repo)}</span>
          </A>
        ))}
      <A to='/new' onClick={onClose} className={cn(MENU_ITEM, 'text-(--c-link)')}>
        <Icon name='plus' /> New repository
      </A>
    </Dialog>
  );
}

function AccountMenu(): React.JSX.Element | null {
  const account = useMe();
  const { navigate } = usePage();
  if (!account) return null;
  const go = (to: string) => (): void => navigate(to);
  const icon = (name: IconName): React.JSX.Element => <Icon name={name} className='text-(--c-fg2)' />;
  return (
    <Dropdown
      label='Account'
      className='w-64'
      trigger={
        <button type='button' aria-label='Open user navigation menu' className='cursor-pointer rounded-full'>
          <Face person={{ login: account.username, avatarUrl: account.avatarUrl }} size={32} />
        </button>
      }
      items={[
        {
          label: <span className='font-semibold'>{account.username}</span>,
          description: account.displayName !== account.username ? account.displayName : undefined,
          onSelect: go(`/${account.username}`)
        },
        'divider',
        { icon: icon('person'), label: 'Profile', onSelect: go(`/${account.username}`) },
        { icon: icon('repo'), label: 'Repositories', onSelect: go(`/${account.username}?tab=repositories`) },
        { icon: icon('star'), label: 'Stars', onSelect: go(`/${account.username}?tab=stars`) },
        'divider',
        { icon: icon('gear'), label: 'Settings', onSelect: go('/settings/profile') },
        { icon: icon('sun'), label: 'Appearance', onSelect: go('/settings/appearance') },
        { icon: icon('key'), label: 'Personal access tokens', onSelect: go('/settings/tokens') },
        'divider',
        {
          label: 'Sign out',
          onSelect: () => {
            signOut(SERVICE);
            navigate('/');
          }
        }
      ]}
    />
  );
}

/** The bar on top of every page. `crumb` is "owner / repo" on repositories, a title elsewhere. */
/** The app has its own bar on top, with the way back. */
export function Header(props: { crumb?: ReactNode; plain?: boolean }): React.JSX.Element | null {
  return usePage().surface === 'app' ? null : <SiteHeader {...props} />;
}

function SiteHeader({ crumb, plain }: { crumb?: ReactNode; plain?: boolean }): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  const [open, setOpen] = useState(false);
  const { unread } = inbox.use((s) => ({ unread: s.items.some((item) => item.unread && !item.done) }));
  if (!account) return <SignedOut />;
  const newItems = (
    <Dropdown
      label='Create new'
      trigger={
        <button
          type='button'
          aria-label='Create new…'
          className='hidden h-8 cursor-pointer items-center gap-1 rounded-md border border-(--c-line) px-2 text-(--c-fg2) hover:bg-(--c-hover) @lg:flex'
        >
          <Icon name='plus' /> <Icon name='triangle-down' />
        </button>
      }
      items={[
        {
          icon: <Icon name='repo' className='text-(--c-fg2)' />,
          label: 'New repository',
          onSelect: () => navigate('/new')
        }
      ]}
    />
  );
  return (
    <header
      className={cn(
        'flex h-16 shrink-0 items-center gap-2 bg-(--c-header) px-4',
        !plain && 'border-b border-(--c-line)'
      )}
    >
      <IconButton icon='three-bars' label='Open menu' boxed onClick={() => setOpen(true)} />
      <Drawer open={open} onClose={() => setOpen(false)} />
      <A to='/' aria-label='Homepage' className='ml-1 shrink-0'>
        <Icon name='mark-github' size={32} />
      </A>
      <div className='min-w-0 flex-1 truncate px-1 text-sm font-semibold'>{crumb ?? 'Dashboard'}</div>
      <SearchBox className='hidden w-72 @3xl:flex' />
      <A
        to='/search'
        aria-label='Search'
        className='grid size-8 place-items-center rounded-md border border-(--c-line) text-(--c-fg2) @3xl:hidden'
      >
        <Icon name='search' />
      </A>
      <span className='mx-1 hidden h-5 w-px bg-(--c-line) @3xl:block' />
      {newItems}
      <IconButton
        icon='issue-opened'
        label='Your issues'
        boxed
        className='hidden! @3xl:grid!'
        onClick={() => navigate('/issues')}
      />
      <IconButton
        icon='git-pull-request'
        label='Your pull requests'
        boxed
        className='hidden! @3xl:grid!'
        onClick={() => navigate('/pulls')}
      />
      <IconButton
        icon='inbox'
        label={unread ? 'You have unread notifications' : 'Notifications'}
        boxed
        dot={unread}
        onClick={() => navigate('/notifications')}
      />
      <AccountMenu />
    </header>
  );
}
