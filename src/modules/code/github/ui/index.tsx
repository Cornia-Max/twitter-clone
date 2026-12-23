import { useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { os, toast } from '@/os/api';
import { OverlayHost } from '@/os/surface';
import { copyText } from '@/ui/code-block';
import { codePalette } from '@/ui/code-theme';
import { restrictionOf, signOut } from '@/world/accounts';
import { SERVICE, useMe } from '../engine/account';
import { rememberReturn } from '../engine/oauth';
import { github } from '../engine/state';
import { AppExplore, AppHome, AppInbox, AppProfile, AppWelcome } from './app/screens';
import { TabBar } from './app/tabs';
import { Login, ResetPassword, SignUp } from './auth';
import { Authorize } from './authorize';
import { PageProvider } from './context';
import { Dashboard, Landing } from './dashboard';
import { Topics, Trending } from './explore';
import { GlobalThreads } from './global-threads';
import { Header } from './header';
import { Blank, Button, IconButton } from './kit';
import { ForkPage, NewRepo } from './new-repo';
import { NotificationsPage } from './notifications';
import { ProfilePage } from './profile';
import { RepoScreen } from './repo/repo';
import { SearchPage } from './search';
import { SettingsScreen } from './settings';
import { codeVars, themeVars } from './theme';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';

/** Pages that ask for an account first. */
const PRIVATE =
  /^\/(new|settings|notifications|issues|pulls|repositories|me)(\/|$)|^\/[^/]+\/[^/]+\/(fork|new|edit|upload|delete|settings|security)(\/|$)/;

const clean = (path: string): string =>
  (path.startsWith('/') ? path : `/${path}`).replace(/\/+(?=\?|$)/, '') || '/';

function Suspended(): React.JSX.Element {
  return (
    <div className='mx-auto w-full max-w-2xl p-6'>
      <Blank
        icon='no-entry'
        title='Your account has been suspended'
        action={<Button onClick={() => signOut(SERVICE)}>Sign out</Button>}
      >
        <p>{restrictionOf(SERVICE)?.reason}</p>
        <p className='mt-2'>
          Access to your account has been suspended because of a violation of the Terms of Service. Write to
          support@github.com to appeal.
        </p>
      </Blank>
    </div>
  );
}

/** Sites have their own top bar; the Android app shows where you are and the way back. */
function AppTop({ title, back, path }: { title: string; back: () => void; path: string }): React.JSX.Element {
  return (
    <div className='flex h-14 shrink-0 items-center gap-1 border-b border-(--c-line-soft) bg-(--c-bg) px-1'>
      <IconButton
        icon='arrow-left'
        label='Back'
        size={24}
        className='size-12! text-(--c-fg)!'
        onClick={back}
      />
      <p className='min-w-0 flex-1 truncate text-lg font-semibold'>{title}</p>
      <IconButton
        icon='link'
        label='Copy link'
        size={20}
        className='size-11! text-(--c-link)!'
        onClick={() => void copyText(`https://github.com${path}`).then(() => toast('Link copied'))}
      />
    </div>
  );
}

export default function GitHub({
  path: given,
  surface,
  navigate: go,
  back
}: SurfaceProps): React.JSX.Element {
  const device = os.use((s) => s.theme);
  const { appearance } = github.use((s) => ({ appearance: s.appearance }));
  const account = useMe();
  const theme = appearance === 'device' ? device : appearance;
  const path = clean(given);
  const [route, search = ''] = path.split(/\?(.*)/s);
  const query = useMemo(() => new URLSearchParams(search), [search]);
  const parts = route.split('/').filter(Boolean);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => void scroller.current?.scrollTo(0, 0), [route]);
  const page = useMemo(
    () => ({ path, navigate: go, back, surface, theme }),
    [path, go, back, surface, theme]
  );
  const style = useMemo(() => ({ ...codePalette(theme), ...codeVars(theme), ...themeVars(theme) }), [theme]);
  // Signing up takes a letter and several pages; whoever sent the player here gets them back afterwards.
  const wanted = route === '/login/oauth/authorize' ? path : query.get('return_to');
  useEffect(() => {
    if (wanted && !account) rememberReturn(wanted);
  }, [wanted, account]);
  const app = surface === 'app';
  const [first = '', second] = parts;
  const root = (children: ReactNode, tab?: string): React.JSX.Element => (
    <PageProvider value={page}>
      <div
        style={style}
        className={cn(
          theme,
          'relative flex h-full flex-col overflow-hidden bg-(--c-bg) font-sans text-sm leading-normal text-(--c-fg)'
        )}
      >
        <OverlayHost>
          {children}
          {tab && <TabBar active={tab} />}
        </OverlayHost>
      </div>
    </PageProvider>
  );
  const scroll = (children: ReactNode): React.JSX.Element => (
    <div
      ref={scroller}
      className='thin-scrollbar flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto [container-type:size]'
    >
      {children}
    </div>
  );

  if (route === '/login/oauth/authorize')
    return root(scroll(account ? <Authorize query={query} /> : <Login next={path} />));
  if (first === 'login' || first === 'signup' || first === 'password_reset') {
    const next = query.get('return_to') ?? '/';
    return root(
      scroll(
        first === 'login' ? (
          <Login next={next.startsWith('/') ? next : '/'} />
        ) : first === 'signup' ? (
          <SignUp suggested={query.get('email') ?? ''} />
        ) : (
          <ResetPassword />
        )
      )
    );
  }
  if (!account && PRIVATE.test(route)) return root(scroll(<Login next={path} />));
  const restriction = account && restrictionOf(SERVICE);
  if (restriction && restriction.kind !== 'limited')
    return root(
      scroll(
        <>
          <Header />
          <Suspended />
        </>
      )
    );

  if (app) {
    if (!account && route === '/') return root(<AppWelcome />);
    if (route === '/') return root(<AppHome />, '/');
    if (route === '/notifications') return root(<AppInbox />, '/notifications');
    if (route === '/explore') return root(<AppExplore />, account ? '/explore' : undefined);
    if (route === '/me' && !query.has('tab')) return root(<AppProfile />, '/me');
  }

  const isRepo = parts.length >= 2 && !['settings', 'new'].includes(first);
  const simple = (title: string, content: ReactNode): React.JSX.Element =>
    root(
      <>
        {app && <AppTop title={title} back={back} path={path} />}
        {scroll(
          <>
            <Header crumb={title} />
            {content}
          </>
        )}
      </>
    );
  if (isRepo && second) {
    const rest = parts.slice(2);
    if (rest[0] === 'fork') return simple('Create a new fork', <ForkPage fullName={`${first}/${second}`} />);
    return root(
      <>
        {app && <AppTop title={`${first} / ${second}`} back={back} path={path} />}
        {scroll(
          <RepoScreen
            key={`${first}/${second}`}
            owner={first}
            name={second}
            view={rest[0] ?? ''}
            rest={rest.slice(1)}
            query={query}
          />
        )}
      </>
    );
  }
  switch (first) {
    case '':
      return root(
        scroll(
          <>
            <Header />
            {account ? <Dashboard /> : <Landing />}
          </>
        )
      );
    case 'new':
      return simple('New repository', <NewRepo suggested={query.get('name') ?? ''} />);
    case 'issues':
      return simple('Issues', <GlobalThreads key='issue' kind='issue' />);
    case 'pulls':
      return simple('Pull requests', <GlobalThreads key='pull' kind='pull' />);
    case 'notifications':
      return simple('Notifications', <NotificationsPage />);
    case 'explore':
    case 'trending':
      return simple(first === 'explore' ? 'Explore' : 'Trending', <Trending />);
    case 'topics':
      return simple('Topics', <Topics />);
    case 'search':
      return simple(
        'Search',
        <SearchPage
          query={query.get('q') ?? ''}
          type={query.get('type') ?? 'repositories'}
          page={Number(query.get('p') ?? 1)}
        />
      );
    case 'settings':
      return simple('Settings', <SettingsScreen section={second ?? 'profile'} rest={parts.slice(2)} />);
    case 'me':
    case 'repositories':
      return simple(
        'Your profile',
        <ProfilePage
          login={account?.username ?? ''}
          tab={first === 'repositories' ? 'repositories' : query.get('tab')}
        />
      );
    default:
      return simple(
        first,
        <ProfilePage key={first} login={decodeURIComponent(first)} tab={query.get('tab')} />
      );
  }
}
