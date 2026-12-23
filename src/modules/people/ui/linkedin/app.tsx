import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  Bookmark,
  BriefcaseBusiness,
  Building2,
  ChevronDown,
  LogOut,
  Settings,
  SquarePlus,
  Users
} from 'lucide-react';
import { os } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { plural } from '@/ui/format';
import { signOut, useAccount } from '@/world/accounts';
import { useCompany } from '@/world/company';
import { unreadIn } from '../../engine/threads';
import { completeProfile, profileViews } from '../../engine/network';
import { linkedin, ME, threads, useMe } from '../../engine/state';
import { Auth, SERVICE } from './auth';
import { CompanyScreen, CompanySetup } from './company';
import { Composer } from './composer';
import { Feed, SavedPosts } from './feed';
import { Hiring } from './hiring';
import { Icon, InMark } from './icons';
import { JobsHome, JobView } from './jobs';
import { Button, DarkContext, Empty, Face, Go, look, NavContext, Small, useNav, useWho } from './kit';
import { Legal } from './legal';
import { Messaging } from './messaging';
import { Network } from './network';
import { Notifications } from './notifications';
import { PostPage } from './post-page';
import { Premium } from './premium';
import { Profile, Viewers } from './profile';
import { Search, SearchBox } from './search';
import { SettingsPage } from './settings';
import type { SurfaceProps } from '@/contracts/module';
import type { IconName } from './icons';

export default function LinkedIn({ path, navigate, back, surface }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const me = useMe();
  const device = os.use((s) => s.theme);
  const theme = linkedin.use((s) => s.settings.theme);
  const dark = (theme === 'device' ? device : theme) === 'dark';
  // Signed in from another service's screen or an older world: the profile is filled in from the account.
  useEffect(() => {
    if (!account || me) return;
    const [firstName, ...rest] = account.displayName.split(' ');
    completeProfile({
      accountId: account.id,
      firstName,
      lastName: rest.join(' '),
      photoUrl: account.avatarUrl
    });
  }, [account, me]);
  return (
    <DarkContext value={dark}>
      <NavContext value={{ path, navigate, back, surface }}>
        <div
          className={cn(look.root, dark && look.dark, '@container h-full bg-(--li-page)')}
          style={{ colorScheme: dark ? 'dark' : 'light' }}
        >
          {path.startsWith('/legal/') ? <Legal path={path} /> : account && me ? <Shell /> : <Auth />}
        </div>
      </NavContext>
    </DarkContext>
  );
}

/** What `/in/anna?tab=x` asks for. */
export function parts(path: string): { at: string[]; query: URLSearchParams } {
  const url = new URL(path, 'https://www.linkedin.com');
  return { at: url.pathname.split('/').filter(Boolean).map(decodeURIComponent), query: url.searchParams };
}

/** Screens with the tab bar. Sign-in addresses show the feed to somebody who is already signed in. */
const TABS = ['feed', 'mynetwork', 'notifications', 'jobs', 'login', 'signup', 'uas'];

function Shell(): React.JSX.Element {
  const { path, navigate } = useNav();
  const { at, query } = parts(path);
  // Shared from another app: /feed?shareActive=true&text=…
  const shared = at[0] === 'feed' && query.get('shareActive') === 'true';
  const [drawer, setDrawer] = useState(false);
  const [writing, setWriting] = useState(false);
  // Opened on top of another screen: these bring their own bar with a way back.
  const top = !at.length || (at.length < 2 && TABS.includes(at[0]));
  const search = at[0] === 'search';
  return (
    <div className='flex h-full flex-col'>
      <DesktopBar />
      {top && (
        <header className='flex h-14 shrink-0 items-center gap-2 bg-(--li-bar) px-3 @3xl:hidden'>
          <button
            type='button'
            aria-label='Open your profile menu'
            className='shrink-0 rounded-full'
            onClick={() => setDrawer(true)}
          >
            <Face id={ME} size={34} />
          </button>
          <Go
            to='/search'
            className='flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-[4px] bg-(--li-field) px-3 text-[14px] text-(--li-soft)'
          >
            <Icon name='search' size={16} /> Search
          </Go>
          <Unread to='/messaging' name='message' label='Messaging' />
        </header>
      )}
      <main className={cn('min-h-0 flex-1', !search && 'bg-(--li-page-app) @3xl:bg-(--li-page)')}>
        <Route />
      </main>
      {top && <BottomBar onPost={() => setWriting(true)} />}
      <Drawer open={drawer} onClose={() => setDrawer(false)} />
      <Composer open={writing} onClose={() => setWriting(false)} />
      <Composer
        open={shared}
        onClose={() => navigate('/feed')}
        text={query.get('text') ?? undefined}
        files={query.get('media')?.split(',').filter(Boolean)}
      />
    </div>
  );
}

function Route(): React.JSX.Element {
  const { path, navigate } = useNav();
  const { at, query } = parts(path);
  const [section = 'feed', second, third] = at;
  if (section === 'feed') return second === 'update' && third ? <PostPage id={third} /> : <Feed />;
  if (section === 'me') return second === 'profile-views' ? <Viewers /> : <Profile slug='me' key='me' />;
  if (section === 'in' && second)
    return <Profile slug={second} key={second} activity={third === 'recent-activity'} />;
  if (section === 'mynetwork') return <Network view={second} />;
  if (section === 'messaging') return <Messaging id={second === 'thread' ? third : second} />;
  if (section === 'notifications') return <Notifications />;
  if (section === 'search') return <Search kind={third ?? 'all'} words={query.get('keywords') ?? ''} />;
  if (section === 'jobs')
    return second === 'view' && third ? (
      <JobView id={third} />
    ) : (
      <JobsHome words={query.get('keywords') ?? ''} />
    );
  if (section === 'my-items') return second === 'saved-jobs' ? <JobsHome words='' saved /> : <SavedPosts />;
  if (section === 'hiring' || section === 'talent') return <Hiring at={at.slice(1)} query={query} />;
  if (section === 'company')
    return second === 'setup' ? (
      <CompanySetup />
    ) : (
      <CompanyScreen slug={second ?? ''} key={second} tab={third} />
    );
  if (section === 'premium') return <Premium />;
  if (section === 'psettings' || section === 'mypreferences' || section === 'settings')
    return <SettingsPage />;
  if (section === 'login' || section === 'signup' || section === 'uas') return <Feed />;
  return (
    <Empty title='This page doesn’t exist' text='Please check your URL or return to LinkedIn home.'>
      <Button look='line' onClick={() => navigate('/feed')}>
        Go to your feed
      </Button>
    </Empty>
  );
}

/* --------------------------------------------------------- bars -------------------------------------------------- */

const useCounts = (): { messages: number; notices: number; invites: number } => {
  const messages = threads.use(
    (s) => Object.values(s.byId).filter((t) => !t.archived && unreadIn(t) > 0).length
  );
  const { notices, invites } = linkedin.use((s) => ({
    notices: s.notices.filter((n) => n.at > s.noticesSeenAt).length,
    invites: s.invites.filter((i) => i.direction === 'in').length
  }));
  return { messages, notices, invites };
};
const Badge = ({ n }: { n: number }): React.JSX.Element | null =>
  n > 0 ? (
    <span className='absolute -top-1 left-[55%] grid h-4 min-w-4 place-items-center rounded-full bg-[#cb112d] px-1 text-[11px] leading-none font-semibold text-white tabular-nums'>
      {n > 99 ? '99+' : n}
    </span>
  ) : null;

function Unread({ to, name, label }: { to: string; name: IconName; label: string }): React.JSX.Element {
  const { messages } = useCounts();
  return (
    <Go
      to={to}
      label={`${label}${messages ? `, ${messages} unread` : ''}`}
      className='relative grid size-10 shrink-0 place-items-center rounded-full text-(--li-button)'
    >
      <span className='relative'>
        <Icon name={name} />
        <Badge n={messages} />
      </span>
    </Go>
  );
}

function BottomBar({ onPost }: { onPost: () => void }): React.JSX.Element {
  const { path } = useNav();
  const { notices, invites } = useCounts();
  const first = parts(path).at[0] ?? 'feed';
  const here = ['login', 'signup', 'uas'].includes(first) ? 'feed' : first;
  const items: { id: string; name: IconName; label: string; n?: number }[] = [
    { id: 'feed', name: 'home', label: 'Home' },
    { id: 'mynetwork', name: 'network', label: 'My Network', n: invites },
    { id: 'post', name: 'post', label: 'Post' },
    { id: 'notifications', name: 'bell', label: 'Notifications', n: notices },
    { id: 'jobs', name: 'jobs', label: 'Jobs' }
  ];
  return (
    <nav
      aria-label='Primary'
      className='flex h-14 shrink-0 border-t border-(--li-line) bg-(--li-bar) @3xl:hidden'
    >
      {items.map(({ id, name, label, n = 0 }) => {
        const on = here === id;
        const inner = (
          <>
            <span className='relative'>
              <Icon name={name} />
              <Badge n={n} />
            </span>
            <span className='text-[11px] leading-4'>{label}</span>
          </>
        );
        const style = cn(
          'relative flex flex-1 flex-col items-center justify-center gap-0.5',
          on
            ? 'text-(--li-text) before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-(--li-text)'
            : 'text-(--li-soft)'
        );
        return id === 'post' ? (
          <button key={id} type='button' className={style} onClick={onPost}>
            {inner}
          </button>
        ) : (
          <Go key={id} to={`/${id}`} className={style}>
            {inner}
          </Go>
        );
      })}
    </nav>
  );
}

function DesktopBar(): React.JSX.Element {
  const { path, navigate } = useNav();
  const { messages, notices, invites } = useCounts();
  const page = linkedin.use((s) => s.page);
  const premium = linkedin.use((s) => s.premium);
  const company = useCompany();
  const dark = linkedin.use((s) => s.settings.theme);
  const here = parts(path).at[0] ?? 'feed';
  const items: { id: string; name: IconName; label: string; n?: number }[] = [
    { id: 'feed', name: 'home', label: 'Home' },
    { id: 'mynetwork', name: 'network', label: 'My Network', n: invites },
    { id: 'jobs', name: 'jobs', label: 'Jobs' },
    { id: 'messaging', name: 'message', label: 'Messaging', n: messages },
    { id: 'notifications', name: 'bell', label: 'Notifications', n: notices }
  ];
  const cell =
    'relative flex h-[52px] min-w-20 flex-col items-center justify-center text-[12px] leading-4 @max-5xl:min-w-14';
  return (
    <header className='hidden h-[52px] shrink-0 border-b border-(--li-line) bg-(--li-bar) @3xl:block'>
      <div className='mx-auto flex h-full max-w-[1128px] items-center px-4 @7xl:px-0'>
        <Go to='/feed' label='LinkedIn home' className='mr-2 shrink-0'>
          <InMark size={34} />
        </Go>
        <SearchBox className='w-[280px] shrink @max-5xl:w-[180px]' />
        <nav aria-label='Primary' className='ml-auto flex'>
          {items.map(({ id, name, label, n = 0 }) => (
            <Go
              key={id}
              to={`/${id}`}
              label={label}
              className={cn(
                cell,
                here === id
                  ? 'text-(--li-text) after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-(--li-text)'
                  : 'text-(--li-soft) hover:text-(--li-text)'
              )}
            >
              <span className='relative'>
                <Icon name={name} />
                <Badge n={n} />
              </span>
              <span className='@max-5xl:hidden'>{label}</span>
            </Go>
          ))}
          <Menu
            align='end'
            className='w-[280px]'
            trigger={
              <button
                type='button'
                className={cn(
                  cell,
                  here === 'me' ? 'text-(--li-text)' : 'text-(--li-soft) hover:text-(--li-text)'
                )}
              >
                <Face id={ME} size={24} />
                <span className='flex items-center @max-5xl:hidden'>
                  Me <ChevronDown size={14} strokeWidth={2.5} />
                </span>
              </button>
            }
            items={[
              { label: 'View profile', icon: <Face id={ME} size={20} />, onSelect: () => navigate('/me') },
              'divider',
              {
                label: 'Saved posts and jobs',
                icon: <Bookmark size={18} />,
                onSelect: () => navigate('/my-items/saved-posts')
              },
              {
                label: 'Settings & Privacy',
                icon: <Settings size={18} />,
                hint: dark === 'device' ? undefined : dark,
                onSelect: () => navigate('/settings')
              },
              'divider',
              ...(company
                ? [
                    {
                      label: page ? `Company: ${company.name}` : 'Create a Company Page',
                      icon: <Building2 size={18} />,
                      onSelect: () => navigate(page ? `/company/${page.slug}` : '/company/setup/new')
                    }
                  ]
                : []),
              {
                label: 'Job posting account',
                icon: <BriefcaseBusiness size={18} />,
                onSelect: () => navigate('/hiring')
              },
              'divider',
              { label: 'Sign Out', icon: <LogOut size={18} />, onSelect: () => signOut(SERVICE) }
            ]}
          />
        </nav>
        <div className='flex border-l border-(--li-line)'>
          <Menu
            align='end'
            className='w-[300px]'
            trigger={
              <button type='button' className={cn(cell, 'text-(--li-soft) hover:text-(--li-text)')}>
                <Grid />
                <span className='flex items-center whitespace-nowrap @max-5xl:hidden'>
                  For Business <ChevronDown size={14} strokeWidth={2.5} />
                </span>
              </button>
            }
            items={[
              {
                label: 'Hire on LinkedIn',
                description: 'Find, attract and recruit talent',
                icon: <Users size={18} />,
                onSelect: () => navigate('/hiring')
              },
              {
                label: 'Post a job',
                description: 'Get qualified applicants quickly',
                icon: <BriefcaseBusiness size={18} />,
                onSelect: () => navigate('/hiring/new')
              },
              {
                label: page ? 'Your Company Page' : 'Create a Company Page',
                icon: page ? <Building2 size={18} /> : <SquarePlus size={18} />,
                onSelect: () => navigate(page ? `/company/${page.slug}` : '/company/setup/new')
              }
            ]}
          />
          {!premium && (
            <Go
              to='/premium'
              className='hidden w-[90px] self-center text-center text-[12px] leading-4 text-(--li-gold) underline @5xl:block'
            >
              Try Premium free
            </Go>
          )}
        </div>
      </div>
    </header>
  );
}
const Grid = (): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={24} height={24} fill='currentColor' aria-hidden>
    <path d='M3 3h4v4H3V3Zm7 4h4V3h-4v4Zm7-4v4h4V3h-4ZM3 14h4v-4H3v4Zm7 0h4v-4h-4v4Zm7 0h4v-4h-4v4ZM3 21h4v-4H3v4Zm7 0h4v-4h-4v4Zm7 0h4v-4h-4v4Z' />
  </svg>
);

/** The menu behind the photo in the app. */
function Drawer({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const { navigate } = useNav();
  const me = useWho(ME);
  const { page, premium } = linkedin.use((s) => ({ page: s.page, premium: s.premium }));
  const { named, hidden } = profileViews(linkedin.use((s) => s.me));
  const dark = linkedin.use((s) => s.settings.theme);
  const device = os.use((s) => s.theme);
  const company = useCompany();
  const go = (to: string) => (): void => {
    onClose();
    navigate(to);
  };
  const row =
    'flex w-full items-center gap-3 rounded px-2 py-3 text-left text-[16px] font-semibold hover:bg-(--li-hover)';
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Profile menu'
      placement='left'
      className={cn(
        look.root,
        (dark === 'device' ? device : dark) === 'dark' && look.dark,
        'flex h-full w-[300px] max-w-[85%] flex-col overflow-y-auto bg-(--li-card)'
      )}
    >
      <div className='border-b border-(--li-line) p-4'>
        <button type='button' className='block text-left' onClick={go('/me')}>
          <Face id={ME} size={64} />
          <b className='mt-2 block text-[20px] leading-7'>{me.name}</b>
          <span className='line-clamp-2 text-[14px] leading-5'>{me.headline}</span>
        </button>
        <button
          type='button'
          className='mt-3 block text-[14px] font-semibold'
          onClick={go('/me/profile-views')}
        >
          <span className='text-(--li-blue)'>{plural(named.length + hidden, 'profile viewer')}</span>
        </button>
      </div>
      <nav className='flex-1 p-2'>
        {page ? (
          <button type='button' className={row} onClick={go(`/company/${page.slug}`)}>
            <Building2 size={22} /> {company?.name}
          </button>
        ) : (
          company && (
            <button type='button' className={row} onClick={go('/company/setup/new')}>
              <SquarePlus size={22} /> Create a Company Page
            </button>
          )
        )}
        <button type='button' className={row} onClick={go('/hiring')}>
          <Users size={22} /> Hire on LinkedIn
        </button>
        <button type='button' className={row} onClick={go('/my-items/saved-posts')}>
          <Bookmark size={22} /> Saved posts
        </button>
      </nav>
      <div className='border-t border-(--li-line) p-2'>
        <button type='button' className={row} onClick={go('/premium')}>
          <span className='size-5 rounded-[3px] bg-[linear-gradient(135deg,#f8c77e,#c37d16)]' />
          {premium ? 'Your Premium' : 'Try Premium free'}
        </button>
        <button type='button' className={row} onClick={go('/settings')}>
          <Settings size={22} /> Settings
        </button>
      </div>
      <Small className='px-4 pb-4'>
        LinkedIn as it runs in this world. Nothing here reaches the real service.
      </Small>
    </Dialog>
  );
}
