import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { useSize } from '@/ui/gestures';
import { useMe, usePostingBlock, useXVisible } from '../engine';
import { Icon } from './core/icons';
import { NavProvider, useNav } from './core/nav';
import { internalPath, to } from './core/routes';
import { useXClass } from './core/theme';
import { XLink } from './parts/link';
import { Empty, Loading, PageHeader } from './parts/page';
import { DisplayDialog, EditProfileDialog, NoteDialog, ShortcutsDialog } from './screens/dialogs';
import { Explore } from './screens/explore';
import { UnsentDialog } from './compose/unsent-dialog';
import { ComposeDialog } from './compose/compose-dialog';
import { Lightbox } from './screens/lightbox';
import { Notifications } from './screens/notifications';
import { Follows } from './screens/follows';
import { Profile } from './screens/profile';
import { Engagements } from './screens/engagements';
import { HiddenReplies } from './screens/hidden-replies';
import { PostPage } from './screens/post-page';
import { Story } from './screens/story';
import { Search } from './screens/search';
import { Home } from './screens/home';
import { ActionsProvider } from './shell/actions-provider';
import { BottomTabs } from './shell/bottom-tabs';
import { GuestBar } from './shell/guest-bar';
import { RightColumn } from './shell/right-column';
import { SideNav } from './shell/side-nav';
import { useShortcuts } from './shell/shortcuts';
import { pageKey, usePages } from './shell/use-pages';
import { openUrl } from '@/os/api';
import { SpaceDock } from '../more/ui/spaces/dock';
import type { SurfaceProps } from '@/contracts/module';
import type { XLayout, XNav } from './core/nav';
import type { Page } from './shell/use-pages';

const Landing = lazy(() => import('./screens/auth').then((m) => ({ default: m.Landing })));
const Signup = lazy(() => import('./screens/auth').then((m) => ({ default: m.Signup })));

function Missing(): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <>
      <PageHeader title='X' />
      <Empty
        title='Hmm...this page doesn’t exist.'
        action={{ label: 'Search', run: () => navigate(to.explore) }}
      >
        Try searching for something else.
      </Empty>
    </>
  );
}

function Screen({ page, refreshes }: { page: Page; refreshes: number }): React.JSX.Element {
  const { route, more, path } = page;
  if (more) {
    const More = more.component;
    return <More path={path} />;
  }
  switch (route.screen) {
    case 'home':
      return <Home refreshes={refreshes} />;
    case 'explore':
      return <Explore tab={route.tab} />;
    case 'search':
      return <Search query={route.query} tab={route.tab} />;
    case 'story':
      return <Story title={route.title} />;
    case 'notifications':
      return <Notifications tab={route.tab} />;
    case 'profile':
      return <Profile handle={route.handle} tab={route.tab} />;
    case 'follows':
      return <Follows handle={route.handle} tab={route.tab} />;
    case 'post':
      return <PostPage id={route.id} />;
    case 'engagements':
      return <Engagements handle={route.handle} id={route.id} tab={route.tab} />;
    case 'hidden':
      return <HiddenReplies id={route.id} />;
    default:
      return <Missing />;
  }
}

/** The dialog over the screen. */
function Over({ page }: { page: Page }): React.JSX.Element | null {
  const { route, more, path } = page;
  if (more) {
    const More = more.component;
    return <More path={path} />;
  }
  switch (route.screen) {
    case 'compose':
      return <ComposeDialog key={path} route={route} />;
    case 'unsent':
      return <UnsentDialog key={route.tab} tab={route.tab} />;
    case 'photo':
      return <Lightbox handle={route.handle} id={route.id} index={route.index} />;
    case 'display':
      return <DisplayDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'edit-profile':
      return <EditProfileDialog />;
    case 'note':
      return <NoteDialog id={route.id} />;
    default:
      return null;
  }
}

/** What visitors may see without an account; everything else shows the front page. */
const PUBLIC = [
  'explore',
  'search',
  'story',
  'profile',
  'post',
  'engagements',
  'hidden',
  'photo',
  'display',
  'shortcuts',
  'missing',
  'follows'
];
const WITH_COMPOSE_BUTTON = ['home', 'explore', 'search', 'story', 'notifications', 'profile'];

function RightSide({ height, children }: { height: number; children: React.ReactNode }): React.JSX.Element {
  const column = useRef<HTMLDivElement>(null);
  const { height: own } = useSize(column);
  return (
    <div className='ml-7 w-[350px] shrink-0'>
      {/* Scrolls along until its end is reached, then stays. */}
      <div ref={column} className='sticky' style={{ top: Math.min(0, height - own) }}>
        {children}
      </div>
    </div>
  );
}

const layoutFor = (width: number): XLayout => (width < 672 ? 'narrow' : width < 1280 ? 'rail' : 'full');

export default function XApp(props: SurfaceProps): React.JSX.Element {
  useXVisible();
  const root = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(root);
  const layout = layoutFor(width);
  const theme = useXClass();
  const me = useMe();
  const block = usePostingBlock();
  const { page, over, navigate, close, memory, scroller, setScroller } = usePages(props);
  const [refreshes, setRefreshes] = useState(0);
  const [reading, setReading] = useState(false);
  const { route, more } = page;
  const narrow = layout === 'narrow';
  const { surface } = props;

  const nav = useMemo<XNav>(
    () => ({ surface, navigate, layout, close, scroller, memory }),
    [surface, navigate, layout, close, scroller, memory]
  );
  const toTop = (): void => {
    if (scroller && scroller.scrollTop > 0) scroller.scrollTo({ top: 0, behavior: 'smooth' });
    else setRefreshes((n) => n + 1);
  };
  useShortcuts(!narrow && !!me, {
    root,
    scroller,
    surface,
    handle: me?.handle,
    navigate,
    refresh: toTop
  });

  useEffect(() => {
    if (!scroller) return;
    let last = scroller.scrollTop;
    const follow = (): void => {
      const { scrollTop } = scroller;
      if (Math.abs(scrollTop - last) > 8) setReading(scrollTop > last && scrollTop > 200);
      last = scrollTop;
    };
    scroller.addEventListener('scroll', follow, { passive: true });
    return () => scroller.removeEventListener('scroll', follow);
  }, [scroller]);

  const signing = !more && route.screen === 'signup';
  const guestOnly = !me && !signing && !(more ? more.guests : PUBLIC.includes(route.screen));
  const bare = signing || guestOnly || more?.layout === 'bare';
  const tabs = narrow && !!me && !bare && !more?.hideTabs?.(page.path);
  const fab = tabs && !block && !more && WITH_COMPOSE_BUTTON.includes(route.screen);
  const stretched = more?.layout === 'wide';
  const screen = <Screen page={page} refreshes={refreshes} />;
  const id = `${me?.id ?? 'guest'}:${pageKey(page)}`;

  return (
    <div ref={root} className={cn(theme, 'relative flex h-full flex-col overflow-hidden')}>
      {width > 0 && (
        <NavProvider value={nav}>
          <ActionsProvider navigate={navigate} raised={tabs}>
            <div
              ref={setScroller}
              className='no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain'
              data-x-scroller
            >
              <Suspense fallback={<Loading />}>
                {bare ? (
                  guestOnly ? (
                    <Landing />
                  ) : more ? (
                    screen
                  ) : (
                    <Signup />
                  )
                ) : narrow ? (
                  <main key={id} className={cn('relative', stretched ? 'h-full' : 'min-h-full')}>
                    <Suspense fallback={<Loading />}>{screen}</Suspense>
                  </main>
                ) : (
                  <div className={cn('mx-auto flex justify-center', stretched ? 'h-full' : 'min-h-full')}>
                    <div
                      className='sticky top-0 z-30 shrink-0'
                      style={{ height: scroller?.clientHeight || height }}
                    >
                      <SideNav path={page.path} wide={layout === 'full'} />
                    </div>
                    <main
                      key={id}
                      className={cn(
                        'relative border-x border-(--x-line)',
                        stretched ? 'h-full w-full max-w-[990px] min-w-0' : 'w-[600px] min-w-0 shrink pb-20'
                      )}
                    >
                      <Suspense fallback={<Loading />}>{screen}</Suspense>
                    </main>
                    {!stretched && width >= 1024 && (
                      <RightSide height={scroller?.clientHeight || height}>
                        <RightColumn
                          screen={route.screen}
                          open={(url) => {
                            const path = internalPath(url);
                            if (path && !path.startsWith('/en/')) navigate(path);
                            else openUrl(url);
                          }}
                        />
                      </RightSide>
                    )}
                  </div>
                )}
              </Suspense>
            </div>
            {fab && (
              <div className='relative z-20 h-0'>
                <XLink
                  path='/compose/post'
                  aria-label='Post'
                  className={cn(
                    'absolute right-4 bottom-4 grid size-14 place-items-center rounded-full bg-(--x-accent) text-(--x-on-accent) shadow-(--x-shadow) transition-opacity duration-300',
                    reading && 'opacity-50'
                  )}
                >
                  <Icon name='compose' size={24} />
                </XLink>
              </div>
            )}
            {me && <SpaceDock path={page.path} />}
            {tabs && <BottomTabs path={page.path} faded={reading} onAgain={toTop} />}
            {!me && !bare && <GuestBar />}
            {over && !(!me && !PUBLIC.includes(over.route.screen) && !over.more) && (
              <Suspense fallback={null}>
                <Over page={over} />
              </Suspense>
            )}
          </ActionsProvider>
        </NavProvider>
      )}
    </div>
  );
}
