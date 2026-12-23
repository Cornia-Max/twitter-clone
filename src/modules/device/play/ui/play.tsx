import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { allApps, isInstalled, openApp, openUrl, os, share, toast } from '@/os/api';
import { askUninstall, canUninstall } from '@/os/shell/launcher/sheets';
import { clock, useNow } from '@/kernel/clock';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { bytes, plural, shortDate } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { getBrand } from '@/ui/brands';
import { useAccount } from '@/world/accounts';
import { useHeld } from '@/world/levers';
import { AccountPicture, Alert, Btn, Empty, Icon, IconBtn, M3, TAP } from '../../shared/kit';
import { parseRoute, routeTo } from '../../shared/route';
import { categoryOf, listed, searchApps, shelves, topApps } from '../catalogue';
import { progressOf } from '../progress';
import { changed } from '../changed';
import { appOfPackage, countApps, counted, isPackage, withCounts } from '../real';
import { AbroadPage, AbroadResults } from './abroad';
import { Answer, Owner, useMade } from './owner';
import { Pictures } from './pictures';
import {
  cancelInstall,
  histogram,
  install,
  play,
  rate,
  toggleWish,
  updatesFor,
  writeReviews,
  writing
} from '../store';
import type { SurfaceProps } from '@/contracts/module';
import type { StoreApp } from '../catalogue';
import type { IconName } from '../../shared/kit';

const LOOK = cn(
  M3,
  'font-roboto [--page:#FFFFFF]! [--text:#202124]! [--sub:#5F6368]! [--line:#DADCE0]! [--hair:#E8EAED]! [--primary:#01875F]! [--active:#E6F3EF]! [--on-active:#056449]! [--high:#F1F3F4]! dark:[--page:#131314]! dark:[--text:#E3E3E3]! dark:[--sub:#C4C7C5]! dark:[--line:#444746]! dark:[--hair:#333537]! dark:[--primary:#6DD5B1]! dark:[--on-primary:#00382A]! dark:[--active:#00513D]! dark:[--on-active:#9FF2D0]! dark:[--high:#282A2C]!'
);

type Go = SurfaceProps['navigate'];
interface Page {
  apps: StoreApp[];
  go: Go;
}

/** play.google.com has other addresses than the app: both lead to the same pages. */
function normal(path: string): string {
  const { pathname, query } = parseRoute(path);
  if (!pathname.startsWith('/store')) return path;
  const id = query.get('id');
  if (id) return `/details/${appOfPackage(id) ?? id}`;
  if (pathname.startsWith('/store/search')) return routeTo('/search', { q: query.get('q') ?? '' });
  return '/';
}

export default function Play({ path, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const { pathname, segments, query } = parseRoute(normal(path));
  const byApp = counted.use((s) => s.byApp);
  const changes = changed.use((s) => s.byApp);
  const apps = useMemo(
    () => listed(allApps(), changes).map((app) => withCounts(app, byApp)),
    [byApp, changes]
  );
  const tab =
    segments[0] === 'search' ? '/search' : /^(you|manage|wishlist)$/.test(segments[0] ?? '') ? '/you' : '/';
  const props = { apps, go: navigate };
  const shown = segments[0] === 'details' ? (segments[1] ?? query.get('id') ?? '') : '';
  useEffect(() => {
    // The page that is open first, then the rest of the store.
    countApps([shown, ...topApps(listed(allApps())).map(({ id }) => id)]);
  }, [shown]);

  let page: React.ReactNode;
  if (segments[0] === 'details')
    page = (
      <Details
        key={segments[1] ?? query.get('id')}
        {...props}
        id={segments[1] ?? query.get('id') ?? ''}
        part={segments[2]}
        back={back}
        surface={surface}
      />
    );
  else if (pathname === '/search')
    page = <Search key={query.get('q')} {...props} first={query.get('q') ?? ''} />;
  else if (pathname === '/you') page = <You {...props} />;
  else if (pathname === '/manage')
    page = <Manage key={query.get('tab')} {...props} back={back} first={query.get('tab') ?? 'overview'} />;
  else if (pathname === '/wishlist') page = <Wishlist {...props} back={back} />;
  else if (segments[0] === 'category')
    page = <Shelf {...props} title={segments[1]} list={topApps(apps, segments[1])} back={back} />;
  else if (segments[0] === 'developer')
    page = (
      <Shelf
        {...props}
        title={segments[1]}
        list={topApps(apps).filter((app) => app.store.developer === segments[1])}
        back={back}
      />
    );
  else page = <Home key={query.get('tab')} {...props} first={query.get('tab') ?? 'foryou'} />;

  const nav: [string, string, IconName, IconName][] = [
    ['/', 'Apps', 'apps', 'apps_fill'],
    ['/search', 'Search', 'search', 'search'],
    ['/you', 'You', 'person', 'person_fill']
  ];
  return (
    <div className={cn(LOOK, '@container flex h-full flex-col bg-(--page)')}>
      <header className='hidden h-16 shrink-0 items-center gap-8 pr-5 pl-8 @3xl:flex'>
        <button type='button' onClick={() => navigate('/')} className='flex items-center gap-2.5'>
          <BrandLogo brand='play' size={36} />
          <span className='font-google text-[22px] text-(--sub)'>Google Play</span>
        </button>
        <nav className='flex h-full gap-8 font-google text-sm font-medium'>
          {nav.map(([to, label]) => (
            <button
              key={to}
              type='button'
              aria-current={tab === to ? 'page' : undefined}
              onClick={() => navigate(to)}
              className={cn('relative h-full', tab === to ? 'text-(--primary)' : 'text-(--sub)')}
            >
              {label}
              {tab === to && (
                <span className='absolute inset-x-0 bottom-0 h-[3px] rounded-t-[3px] bg-(--primary)' />
              )}
            </button>
          ))}
        </nav>
        <span className='flex-1' />
        <IconBtn icon='search' label='Search' className='text-(--sub)' onClick={() => navigate('/search')} />
        <button
          type='button'
          aria-label='Account'
          onClick={() => navigate('/you')}
          className={cn('rounded-full', TAP)}
        >
          <AccountPicture />
        </button>
      </header>
      <main className='flex min-h-0 flex-1 flex-col'>{page}</main>
      {segments[0] !== 'details' && (
        <nav className='flex h-14 shrink-0 border-t border-(--line) @3xl:hidden'>
          {nav.map(([to, label, icon, on]) => (
            <button
              key={to}
              type='button'
              aria-current={tab === to ? 'page' : undefined}
              onClick={() => navigate(to, { replace: true })}
              className={cn(
                'flex flex-1 flex-col items-center justify-center gap-0.5 font-google text-sm font-medium',
                TAP,
                tab === to ? 'text-(--primary)' : 'text-(--sub)'
              )}
            >
              <Icon name={tab === to ? on : icon} size={22} />
              <span className='leading-4'>{label}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

/* ------------------------------------------------------- parts --------------------------------------------------- */

const ICON_SHADOW =
  'rounded-[20%]! shadow-[0_1px_2px_rgb(60_64_67/0.3),0_1px_3px_1px_rgb(60_64_67/0.15)] dark:shadow-none';
const rating = (app: StoreApp): string => (app.store.rating ?? 0).toFixed(1);

/** New apps have no rating yet. */
function Rating({ app }: { app: StoreApp }): React.JSX.Element | null {
  if (!app.store.rating) return null;
  return (
    <span className='inline-flex items-center gap-0.5 text-sm text-(--sub)'>
      {rating(app)}
      <Icon name='star_fill' size={14} />
    </span>
  );
}

/** Live state of one app: what the button says and how far the download is. */
function useInstall(app: StoreApp): {
  installed: boolean;
  update: boolean;
  progress: ReturnType<typeof progressOf> | null;
  total: number;
} {
  const installed = os.use((s) => s.installed.includes(app.id));
  const { download, editions } = play.use((s) => ({ download: s.downloads[app.id], editions: s.editions }));
  const now = useNow(download ? 200 : 60_000);
  const held = useHeld('store_app', app.id);
  return {
    installed,
    // What the store has stopped gets no new version, whatever the phone has.
    update: !held && updatesFor([app], installed ? [app.id] : [], editions).length > 0,
    progress: download ? progressOf(download, now) : null,
    total: download?.bytes ?? app.store.sizeMb * 1e6
  };
}

function statusText({ phase, got, share }: ReturnType<typeof progressOf>, total: number): string {
  if (phase === 'waiting') return 'Pending';
  if (phase === 'downloading')
    return `${Math.floor(share * 100)}% of ${bytes(total, { digits: total < 1e8 ? 1 : 0 })}`;
  return got >= total ? 'Installing…' : 'Pending';
}

/** The icon, with a ring around it while it is being loaded. */
function AppIcon({
  app,
  size,
  progress
}: {
  app: StoreApp;
  size: number;
  progress?: ReturnType<typeof progressOf> | null;
}): React.JSX.Element {
  if (!progress)
    return (
      <BrandLogo brand={app.brand} size={size} variant='tile' className={ICON_SHADOW} title={app.name} />
    );
  const r = size / 2 - 2;
  const around = 2 * Math.PI * r;
  return (
    <span className='relative grid shrink-0 place-items-center' style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        className={cn('absolute inset-0 -rotate-90', progress.phase !== 'downloading' && 'animate-spin')}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill='none' strokeWidth={3} className='stroke-(--hair)' />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill='none'
          strokeWidth={3}
          strokeLinecap='round'
          strokeDasharray={around}
          strokeDashoffset={around * (1 - (progress.phase === 'downloading' ? progress.share : 0.25))}
          className='stroke-(--primary) transition-[stroke-dashoffset] duration-200'
        />
      </svg>
      <BrandLogo
        brand={app.brand}
        size={Math.round(size * 0.58)}
        variant='tile'
        className='rounded-full!'
        title={app.name}
      />
    </span>
  );
}

function SmallButton({ app }: { app: StoreApp }): React.JSX.Element {
  const { installed, update, progress } = useInstall(app);
  const held = useHeld('store_app', app.id);
  if (progress)
    return progress.phase === 'installing' ? (
      <span className='w-10' />
    ) : (
      <IconBtn
        icon='close'
        label={`Cancel ${app.name}`}
        size={40}
        onClick={() => cancelInstall(app.id)}
        className='text-(--sub)'
      />
    );
  const label = update ? 'Update' : installed ? 'Open' : 'Install';
  if (!installed && held && held.mode !== 'review')
    return <span className='max-w-24 shrink-0 text-right text-xs leading-4 text-(--sub)'>Not available</span>;
  return (
    <button
      type='button'
      aria-label={`${label} ${app.name}`}
      onClick={() => (installed && !update ? openApp(app.id) : void install(app.id))}
      className={cn(
        'h-8 shrink-0 rounded-lg px-4 font-google text-sm font-medium',
        TAP,
        installed && !update ? 'bg-(--active) text-(--on-active)' : 'bg-(--primary) text-(--on-primary)'
      )}
    >
      {label}
    </button>
  );
}

function AppRow({
  app,
  go,
  rank,
  action = true
}: {
  app: StoreApp;
  go: Go;
  rank?: number;
  action?: boolean;
}): React.JSX.Element {
  const { progress, installed, total } = useInstall(app);
  return (
    <div className='flex items-center gap-4 py-2.5 pr-1'>
      <button
        type='button'
        onClick={() => go(`/details/${app.id}`)}
        className='flex min-w-0 flex-1 items-center gap-4 text-left'
      >
        {rank && (
          <span className='w-5 shrink-0 text-center font-google text-sm font-medium text-(--sub)'>
            {rank}
          </span>
        )}
        <AppIcon app={app} size={56} progress={progress} />
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-[15px] leading-5'>{app.name}</span>
          <span className='block truncate text-[13px] leading-[18px] text-(--sub)'>
            {progress ? statusText(progress, total) : `${app.store.developer} · ${categoryOf(app)}`}
          </span>
          {!progress && (
            <span className='flex items-center gap-2 text-[13px] leading-[18px] text-(--sub)'>
              {installed ? (
                <span className='flex items-center gap-1'>
                  <Icon name='check_circle' size={14} /> Installed
                </span>
              ) : (
                <>
                  <Rating app={app} />
                  {bytes(app.store.sizeMb * 1e6)}
                </>
              )}
            </span>
          )}
        </span>
      </button>
      {action && <SmallButton app={app} />}
    </div>
  );
}

function Head({ children, onMore }: { children: React.ReactNode; onMore?: () => void }): React.JSX.Element {
  const text = 'font-google text-lg leading-6 font-medium @3xl:text-[22px] @3xl:leading-7';
  return onMore ? (
    <button
      type='button'
      onClick={onMore}
      className={cn(
        'group flex w-full items-center justify-between gap-4 text-left @3xl:w-auto @3xl:justify-start',
        text
      )}
    >
      {children}
      <Icon name='arrow_forward' className='text-(--sub) transition-transform group-hover:translate-x-1' />
    </button>
  ) : (
    <h2 className={text}>{children}</h2>
  );
}

function Tiles({
  title,
  list,
  go,
  onMore
}: {
  title: string;
  list: StoreApp[];
  go: Go;
  onMore?: () => void;
}): React.JSX.Element {
  return (
    <section className='pt-8 first:pt-4'>
      <div className='px-6 @3xl:px-18'>
        <Head onMore={onMore}>{title}</Head>
      </div>
      <div className='flex items-start gap-3 overflow-x-auto px-6 pt-5 pb-1 [scrollbar-width:none] @3xl:gap-6 @3xl:px-18'>
        {list.map((app) => (
          <button
            key={app.id}
            type='button'
            onClick={() => go(`/details/${app.id}`)}
            className='w-[113px] shrink-0 text-left @3xl:w-[148px]'
          >
            <span className='block @3xl:hidden'>
              <BrandLogo brand={app.brand} size={113} variant='tile' className={ICON_SHADOW} />
            </span>
            <span className='hidden @3xl:block'>
              <BrandLogo brand={app.brand} size={148} variant='tile' className={ICON_SHADOW} />
            </span>
            <span className='mt-3 line-clamp-2 block text-sm leading-5 tracking-[0.2px]'>{app.name}</span>
            <Rating app={app} />
          </button>
        ))}
      </div>
    </section>
  );
}

function BackBar({
  title,
  back,
  children
}: {
  title: string;
  back: () => void;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header className='flex h-14 shrink-0 items-center px-1 @3xl:px-14'>
      <IconBtn icon='arrow_back' label='Back' onClick={back} />
      <h1 className='min-w-0 flex-1 truncate px-3 font-google text-xl'>{title}</h1>
      {children}
    </header>
  );
}

const chipLook = (on: boolean): string =>
  cn(
    'inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-4 font-google text-sm font-medium whitespace-nowrap',
    TAP,
    on ? 'border-transparent bg-(--active) text-(--on-active)' : 'border-(--line) text-(--sub)'
  );

/* ------------------------------------------------------- home ---------------------------------------------------- */

function Home({ apps, go, first }: Page & { first: string }): React.JSX.Element {
  const [tab, setTab] = useState(first);
  const [category, setCategory] = useState('');
  const [hideMine, setHideMine] = useState(false);
  const installed = os.use((s) => s.installed);
  const groups = useMemo(() => shelves(apps), [apps]);
  const open = (id: string): void => {
    setTab(id);
    go(id === 'foryou' ? '/' : `/?tab=${id}`, { replace: true });
  };
  const fresh = topApps(apps).filter(({ id }) => !installed.includes(id));
  const chart = topApps(apps, category || undefined).filter(({ id }) => !hideMine || !installed.includes(id));
  return (
    <>
      <header className='flex h-14 shrink-0 items-center gap-2 pr-3 pl-5 @3xl:hidden'>
        <BrandLogo brand='play' size={34} />
        <span className='flex-1 font-google text-[22px] text-(--sub)'>Google Play</span>
        <IconBtn
          icon='search'
          label='Search apps'
          size={44}
          className='text-(--sub)'
          onClick={() => go('/search')}
        />
        <button
          type='button'
          aria-label='Account'
          onClick={() => go('/you')}
          className={cn('rounded-full', TAP)}
        >
          <AccountPicture />
        </button>
      </header>
      <div
        role='tablist'
        className='flex shrink-0 gap-3 overflow-x-auto px-6 py-3 [scrollbar-width:none] @3xl:px-18'
      >
        {[
          ['foryou', 'For you'],
          ['charts', 'Top charts'],
          ['categories', 'Categories']
        ].map(([id, label]) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={tab === id}
            onClick={() => open(id)}
            className={chipLook(tab === id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-10'>
        {!apps.length && <Empty icon='apps' title='No apps in the store yet' />}
        {tab === 'foryou' && apps.length > 0 && (
          <>
            {fresh.length > 0 && <Tiles title='Not on your phone yet' list={fresh} go={go} />}
            <Tiles
              title='Popular apps'
              list={topApps(apps).slice(0, 12)}
              go={go}
              onMore={() => open('charts')}
            />
            {groups
              .filter((group) => group.apps.length >= 3)
              .map((group) => (
                <Tiles
                  key={group.category}
                  title={group.category}
                  list={group.apps}
                  go={go}
                  onMore={() => go(`/category/${encodeURIComponent(group.category)}`)}
                />
              ))}
          </>
        )}
        {tab === 'charts' && (
          <div className='mx-auto max-w-3xl px-6 @3xl:mx-0 @3xl:max-w-none @3xl:px-18'>
            <div className='flex flex-wrap items-center gap-2 pb-2'>
              <button
                type='button'
                role='switch'
                aria-checked={hideMine}
                onClick={() => setHideMine(!hideMine)}
                className={chipLook(hideMine)}
              >
                {hideMine && <Icon name='check' size={18} />} Hide installed
              </button>
              <button type='button' className={chipLook(!category)} onClick={() => setCategory('')}>
                All categories
              </button>
              {groups.slice(0, 5).map((group) => (
                <button
                  key={group.category}
                  type='button'
                  className={chipLook(category === group.category)}
                  onClick={() => setCategory(group.category)}
                >
                  {group.category}
                </button>
              ))}
            </div>
            <p className='pb-1 text-xs text-(--sub)'>Most downloads first</p>
            <div className='grid grid-cols-1 gap-x-14 @3xl:grid-cols-2'>
              {chart.map((app, i) => (
                <AppRow key={app.id} app={app} go={go} rank={i + 1} />
              ))}
            </div>
            {!chart.length && <Empty icon='check_circle' title='You have all of these' />}
          </div>
        )}
        {tab === 'categories' && (
          <div className='grid grid-cols-1 gap-x-10 px-6 @3xl:grid-cols-2 @3xl:px-18'>
            {[...groups]
              .sort((a, b) => a.category.localeCompare(b.category))
              .map((group) => (
                <button
                  key={group.category}
                  type='button'
                  onClick={() => go(`/category/${encodeURIComponent(group.category)}`)}
                  className='flex h-18 items-center gap-4 text-left'
                >
                  <span className='flex w-16 -space-x-3'>
                    {group.apps.slice(0, 3).map((app) => (
                      <BrandLogo
                        key={app.id}
                        brand={app.brand}
                        size={30}
                        variant='tile'
                        className='rounded-lg! ring-2 ring-(--page)'
                      />
                    ))}
                  </span>
                  <span className='min-w-0 flex-1 text-base'>{group.category}</span>
                  <span className='text-sm text-(--sub)'>{plural(group.apps.length, 'app')}</span>
                  <Icon name='chevron_right' className='text-(--sub)' />
                </button>
              ))}
          </div>
        )}
      </div>
    </>
  );
}

function Shelf({
  title,
  list,
  go,
  back
}: Page & { title: string; list: StoreApp[]; back: () => void }): React.JSX.Element {
  return (
    <>
      <BackBar title={title} back={back} />
      <div className='thin-scrollbar grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-x-14 overflow-y-auto px-6 pb-10 @3xl:grid-cols-2 @3xl:px-18'>
        {list.map((app) => (
          <AppRow key={app.id} app={app} go={go} />
        ))}
        {!list.length && <Empty icon='apps' title='Nothing on this shelf' />}
      </div>
    </>
  );
}

/* ------------------------------------------------------ search --------------------------------------------------- */

function Search({ apps, go, first }: Page & { first: string }): React.JSX.Element {
  const [text, setText] = useState(first);
  const query = useDeferredValue(text).trim();
  const found = useMemo(() => searchApps(apps, query), [apps, query]);
  const recent = play.use((s) => s.searches);
  const groups = useMemo(() => shelves(apps), [apps]);
  const remember = (): void => {
    if (!query) return;
    go(routeTo('/search', { q: query }), { replace: true });
    play.set((s) => void (s.searches = [query, ...s.searches.filter((item) => item !== query)].slice(0, 8)));
  };
  return (
    <>
      <form
        role='search'
        className='mx-4 mt-2 mb-1 flex h-13 shrink-0 items-center rounded-full bg-(--high) pr-1 pl-4 @3xl:mx-18 @3xl:max-w-2xl'
        onSubmit={(event) => {
          event.preventDefault();
          remember();
        }}
      >
        <Icon name='search' className='text-(--sub)' />
        <input
          autoFocus={!first}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={remember}
          placeholder='Search apps'
          aria-label='Search apps'
          enterKeyHint='search'
          className='h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-(--sub)'
        />
        {text && <IconBtn icon='close' label='Clear' onClick={() => setText('')} />}
      </form>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pb-10 @3xl:px-18'>
        {query ? (
          <>
            <div className='grid grid-cols-1 gap-x-14 pt-2 @3xl:grid-cols-2'>
              {found.map((app) => (
                <AppRow key={app.id} app={app} go={go} />
              ))}
            </div>
            <AbroadResults key={query} query={query} go={go} />
          </>
        ) : (
          <>
            {recent.length > 0 && (
              <section className='pt-3'>
                <div className='flex items-center justify-between'>
                  <Head>Recent searches</Head>
                  <Btn onClick={() => play.set((s) => void (s.searches = []))}>Clear</Btn>
                </div>
                {recent.map((item) => (
                  <button
                    key={item}
                    type='button'
                    onClick={() => setText(item)}
                    className='flex h-12 w-full items-center gap-4 text-left text-[15px]'
                  >
                    <Icon name='history' size={22} className='text-(--sub)' /> {item}
                  </button>
                ))}
              </section>
            )}
            <section className='pt-5'>
              <Head>Explore apps</Head>
              <div className='grid grid-cols-2 gap-3 pt-4 @3xl:grid-cols-4'>
                {groups.map((group) => (
                  <button
                    key={group.category}
                    type='button'
                    onClick={() => go(`/category/${encodeURIComponent(group.category)}`)}
                    className={cn(
                      'flex h-20 items-center justify-between gap-2 overflow-hidden rounded-xl bg-(--high) pr-3 pl-4 text-left font-google text-sm font-medium',
                      TAP
                    )}
                  >
                    <span className='min-w-0'>{group.category}</span>
                    <BrandLogo brand={group.apps[0].brand} size={36} variant='tile' className='rounded-xl!' />
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}

/* -------------------------------------------------------- you ---------------------------------------------------- */

function You({ apps, go }: Page): React.JSX.Element {
  const account = useAccount('google');
  const { editions, wishlist, mine } = play.use((s) => ({
    editions: s.editions,
    wishlist: s.wishlist,
    mine: s.mine
  }));
  const installed = os.use((s) => s.installed);
  const updates = updatesFor(apps, installed, editions).length;
  const row = (icon: IconName, title: string, detail: string, run: () => void): React.JSX.Element => (
    <button
      key={title}
      type='button'
      onClick={run}
      className={cn('flex min-h-16 w-full items-center gap-5 rounded-2xl px-4 text-left', TAP)}
    >
      <Icon name={icon} className='text-(--sub)' />
      <span className='flex-1'>
        <span className='block text-base'>{title}</span>
        <span className='block text-sm text-(--sub)'>{detail}</span>
      </span>
      <Icon name='chevron_right' className='text-(--sub)' />
    </button>
  );
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-10 @3xl:px-18'>
      <div className='mx-auto max-w-2xl'>
        {account ? (
          <button
            type='button'
            onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
            className={cn('mb-4 flex w-full items-center gap-4 rounded-3xl bg-(--high) p-5 text-left', TAP)}
          >
            <AccountPicture size={56} />
            <span className='min-w-0'>
              <span className='block truncate font-google text-lg font-medium'>{account.displayName}</span>
              <span className='block truncate text-sm text-(--sub)'>{account.email}</span>
              <span className='mt-1 block text-sm font-medium text-(--primary)'>
                Manage your Google Account
              </span>
            </span>
          </button>
        ) : (
          <div className='mb-4 rounded-3xl bg-(--high) p-6'>
            <h2 className='font-google text-lg font-medium'>Sign in to install apps</h2>
            <p className='pt-1 pb-4 text-sm text-(--sub)'>Google Play needs a Google Account.</p>
            <Btn look='filled' onClick={() => openUrl('https://accounts.google.com/', { preferApp: true })}>
              Sign in
            </Btn>
          </div>
        )}
        {row(
          'grid_view',
          'Manage apps',
          updates ? `${plural(updates, 'update')} available` : 'Everything is up to date',
          () => go('/manage')
        )}
        {row('bookmark', 'Wishlist', plural(wishlist.length, 'app'), () => go('/wishlist'))}
        {row('reviews', 'Your reviews', plural(Object.keys(mine).length, 'review'), () =>
          go('/manage?tab=reviews')
        )}
        {row('settings', 'Apps on this phone', 'Notifications, storage and defaults', () =>
          openApp('settings', '/apps')
        )}
      </div>
    </div>
  );
}

function Wishlist({ apps, go, back }: Page & { back: () => void }): React.JSX.Element {
  const ids = play.use((s) => s.wishlist);
  const list = ids.flatMap((id) => apps.find((app) => app.id === id) ?? []);
  return list.length ? (
    <Shelf apps={apps} go={go} back={back} title='Wishlist' list={list} />
  ) : (
    <>
      <BackBar title='Wishlist' back={back} />
      <Empty icon='bookmark' title='Your wishlist is empty'>
        Add an app on its page to find it here later.
      </Empty>
    </>
  );
}

function Manage({ apps, go, back, first }: Page & { back: () => void; first: string }): React.JSX.Element {
  const [tab, setTab] = useState(first);
  const [sort, setSort] = useState<'name' | 'size' | 'recent'>('recent');
  const installed = os.use((s) => s.installed);
  const { editions, downloads, mine } = play.use((s) => ({
    editions: s.editions,
    downloads: s.downloads,
    mine: s.mine
  }));
  const have = apps.filter(({ id }) => installed.includes(id));
  const updates = updatesFor(apps, installed, editions);
  const loading = apps.filter(({ id }) => downloads[id]);
  const total = have.reduce((sum, app) => sum + app.store.sizeMb * 1e6, 0);
  const sorted = [...have].sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name)
      : sort === 'size'
        ? b.store.sizeMb - a.store.sizeMb
        : (editions[b.id]?.at ?? 0) - (editions[a.id]?.at ?? 0)
  );
  return (
    <>
      <BackBar title='Manage apps' back={back} />
      <div
        role='tablist'
        className='flex shrink-0 gap-3 overflow-x-auto px-6 py-2 [scrollbar-width:none] @3xl:px-18'
      >
        {[
          ['overview', 'Overview'],
          ['installed', 'Installed'],
          ['reviews', 'Your reviews']
        ].map(([id, label]) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={chipLook(tab === id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pb-10 @3xl:px-18'>
        {tab === 'overview' && (
          <div className='max-w-2xl divide-y divide-(--hair)'>
            <section className='flex items-start gap-5 py-5'>
              <Icon name={updates.length ? 'update' : 'check_circle'} className='mt-0.5 text-(--primary)' />
              <div className='flex-1'>
                <p className='text-base'>
                  {updates.length ? `${plural(updates.length, 'update')} available` : 'All apps up to date'}
                </p>
                <p className='text-sm text-(--sub)'>
                  {updates.length
                    ? `${updates.map(({ name }) => name).join(', ')}. ${bytes(updates.reduce((sum, app) => sum + app.store.sizeMb * 1e6, 0))}`
                    : 'New editions of your apps show up here.'}
                </p>
                {updates.length > 0 && (
                  <Btn className='-ml-3' onClick={() => updates.forEach(({ id }) => void install(id))}>
                    Update all
                  </Btn>
                )}
              </div>
            </section>
            {loading.length > 0 && (
              <section className='py-3'>
                <h2 className='pt-2 text-sm text-(--sub)'>Downloads</h2>
                {loading.map((app) => (
                  <AppRow key={app.id} app={app} go={go} />
                ))}
              </section>
            )}
            <section className='flex items-start gap-5 py-5'>
              <Icon name='storage' className='mt-0.5 text-(--primary)' />
              <div className='flex-1'>
                <p className='text-base'>
                  {plural(have.length, 'app')}, {bytes(total)}
                </p>
                <Btn className='-ml-3' onClick={() => setTab('installed')}>
                  Manage
                </Btn>
              </div>
            </section>
          </div>
        )}
        {tab === 'installed' && (
          <>
            <div className='flex flex-wrap gap-2 py-3'>
              {(
                [
                  ['recent', 'Recently added'],
                  ['name', 'Name'],
                  ['size', 'Size']
                ] as const
              ).map(([id, label]) => (
                <button key={id} type='button' className={chipLook(sort === id)} onClick={() => setSort(id)}>
                  {label}
                </button>
              ))}
            </div>
            <div className='grid grid-cols-1 gap-x-14 @3xl:grid-cols-2'>
              {sorted.map((app) => (
                <div key={app.id} className='flex items-center'>
                  <div className='min-w-0 flex-1'>
                    <AppRow app={app} go={go} action={false} />
                  </div>
                  <span className='px-2 text-sm text-(--sub)'>{bytes(app.store.sizeMb * 1e6)}</span>
                  {canUninstall(app.id) && (
                    <IconBtn
                      icon='delete'
                      label={`Uninstall ${app.name}`}
                      className='text-(--sub)'
                      onClick={() => void askUninstall(app.id)}
                    />
                  )}
                </div>
              ))}
            </div>
            {!sorted.length && <Empty icon='apps' title='No apps from the store yet' />}
          </>
        )}
        {tab === 'reviews' &&
          (Object.keys(mine).length ? (
            <div className='max-w-2xl divide-y divide-(--hair)'>
              {Object.entries(mine)
                .sort(([, a], [, b]) => b.at - a.at)
                .map(([id, review]) => {
                  const app = apps.find((other) => other.id === id);
                  return (
                    app && (
                      <button
                        key={id}
                        type='button'
                        onClick={() => go(`/details/${id}`)}
                        className='flex w-full gap-4 py-4 text-left'
                      >
                        <BrandLogo brand={app.brand} size={44} variant='tile' className={ICON_SHADOW} />
                        <span className='min-w-0 flex-1'>
                          <span className='block'>{app.name}</span>
                          <Stars value={review.stars} />{' '}
                          <span className='text-xs text-(--sub)'>{shortDate(review.at)}</span>
                          <span className='block text-sm break-words text-(--sub)'>{review.text}</span>
                        </span>
                      </button>
                    )
                  );
                })}
            </div>
          ) : (
            <Empty icon='reviews' title='You have not reviewed an app yet'>
              Rate an app on its page once it is installed.
            </Empty>
          ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------- an app ------------------------------------------------- */

export function Stars({
  value,
  size = 14,
  onPick
}: {
  value: number;
  size?: number;
  onPick?: (stars: number) => void;
}): React.JSX.Element {
  return (
    <span
      className='inline-flex align-middle'
      role={onPick ? undefined : 'img'}
      aria-label={onPick ? undefined : `${value} of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const icon = (
          <Icon
            name={star <= Math.round(value) ? 'star_fill' : 'star'}
            size={size}
            className={star <= Math.round(value) ? 'text-(--primary)' : 'text-(--line)'}
          />
        );
        return onPick ? (
          <button
            key={star}
            type='button'
            aria-label={plural(star, 'star')}
            aria-pressed={star === value}
            onClick={() => onPick(star)}
            className='p-1.5'
          >
            {icon}
          </button>
        ) : (
          <span key={star}>{icon}</span>
        );
      })}
    </span>
  );
}

function Details({
  apps,
  go,
  id,
  part,
  back,
  surface
}: Page & {
  id: string;
  part?: string;
  back: () => void;
  surface: SurfaceProps['surface'];
}): React.JSX.Element {
  const app = apps.find((other) => other.id === (appOfPackage(id) ?? id));
  if (!app && isPackage(id)) return <AbroadPage id={id} go={go} back={back} />;
  if (!app)
    return (
      <>
        <BackBar title='' back={back} />
        <Empty icon='apps' title='Item not found'>
          <Btn onClick={() => go('/', { replace: true })}>Go to Google Play</Btn>
        </Empty>
      </>
    );
  if (part === 'about')
    return (
      <Part title='About this app' app={app} back={back}>
        <p className='text-[15px] leading-6 whitespace-pre-wrap'>{app.store.description}</p>
        <AppFacts app={app} />
      </Part>
    );
  if (part === 'safety')
    return (
      <Part title='Data safety' app={app} back={back}>
        <SafetyFacts app={app} full />
      </Part>
    );
  if (part === 'reviews')
    return (
      <Part title='Ratings and reviews' app={app} back={back}>
        <Reviews app={app} all />
      </Part>
    );
  return <DetailsPage app={app} apps={apps} go={go} back={back} surface={surface} />;
}

function Part({
  title,
  app,
  back,
  children
}: {
  title: string;
  app: StoreApp;
  back: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <header className='flex h-16 shrink-0 items-center border-b border-(--hair) px-1 @3xl:px-14'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <BrandLogo brand={app.brand} size={36} variant='tile' className={cn('mr-3 ml-1', ICON_SHADOW)} />
        <span className='min-w-0'>
          <span className='block truncate font-google text-base leading-5 font-medium'>{app.name}</span>
          <span className='block text-sm text-(--sub)'>{title}</span>
        </span>
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
        <div className='max-w-3xl px-6 py-5 @3xl:px-18'>{children}</div>
      </div>
    </>
  );
}

function AppFacts({ app }: { app: StoreApp }): React.JSX.Element {
  const edition = play.use((s) => s.editions[app.id]);
  const rows: [string, string][] = [
    ['Offered by', app.store.developer],
    ['Category', categoryOf(app)],
    ...(app.store.downloads ? [['Downloads', app.store.downloads] as [string, string]] : []),
    ['Download size', bytes(app.store.sizeMb * 1e6)],
    ['Content rating', app.store.contentRating ?? 'Everyone'],
    ...(isInstalled(app.id) && edition
      ? ([['On this phone since', shortDate(edition.at)]] as [string, string][])
      : [])
  ];
  return (
    <dl className='mt-8 border-t border-(--hair) pt-4 text-sm'>
      <dt className='pb-3 font-google text-lg font-medium'>App info</dt>
      {rows.map(([term, value]) => (
        <div key={term} className='flex justify-between gap-6 py-2'>
          <dt>{term}</dt>
          <dd className='text-right text-(--sub)'>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SafetyFacts({ app, full }: { app: StoreApp; full?: boolean }): React.JSX.Element {
  const facts: [IconName, string, string][] = [
    [
      'smartphone',
      'Kept in this browser',
      `What you type, save and buy in ${app.name} is stored on this device and nowhere else.`
    ],
    [
      'share_location',
      'Shared with Anthropic',
      'Text that people in this world read is sent to Claude with your own API key, so that they can answer.'
    ],
    ['encrypted', 'Encrypted in transit', 'Requests to Anthropic and to public websites go over HTTPS.'],
    ['delete', 'You can delete it', 'Resetting the world in Settings removes everything.']
  ];
  return (
    <div className={cn(!full && 'rounded-lg border border-(--line) p-5')}>
      {full && (
        <p className='pb-5 text-sm leading-5 text-(--sub)'>
          This is the {app.name} of this simulated world, not the app of {app.store.developer}. These
          statements are about what happens here.
        </p>
      )}
      <ul className='flex flex-col gap-4'>
        {facts.slice(0, full ? 4 : 3).map(([icon, title, text]) => (
          <li key={title} className='flex gap-5 text-sm leading-5'>
            <Icon name={icon} size={20} className='mt-0.5 text-(--sub)' />
            <span>
              <span className={cn('block', full && 'text-base')}>{title}</span>
              <span className='block text-[13px] text-(--sub)'>{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MainButtons({ app }: { app: StoreApp }): React.JSX.Element {
  const off = changed.use((s) => !!s.byApp[app.id]?.off);
  const { installed, update, progress } = useInstall(app);
  const held = useHeld('store_app', app.id);
  const big =
    'h-9 flex-1 rounded-lg font-google text-sm font-medium @3xl:h-11 @3xl:w-[200px] @3xl:flex-none @3xl:text-base';
  const filled = 'bg-(--primary) text-(--on-primary)';
  const plain = 'border border-(--line) text-(--primary)';
  if (progress)
    return (
      <div className='flex gap-3'>
        <button
          type='button'
          disabled={progress.phase === 'installing'}
          onClick={() => cancelInstall(app.id)}
          className={cn(big, plain, TAP)}
        >
          Cancel
        </button>
        <button
          type='button'
          disabled
          className={cn(big, installed ? 'bg-(--active) text-(--on-active)' : 'bg-(--high) text-(--sub)')}
        >
          Open
        </button>
      </div>
    );
  const notice = held && (
    <p role='status' className='rounded-lg bg-(--high) px-4 py-3 text-sm leading-5 text-(--sub)'>
      {held.mode === 'review'
        ? 'The latest version of this app is still in review at Google Play. Until then there are no updates.'
        : held.mode === 'country'
          ? 'This item isn’t available in your country.'
          : 'This app isn’t available on Google Play any more.'}{' '}
      {installed && held.mode !== 'review' && 'You can go on using it, but it gets no updates. '}
      {held.answer && (
        <>
          {app.store.developer}: “{held.answer.text}”{' '}
        </>
      )}
      <SimMark provenance='simulated' />
    </p>
  );
  if (!installed && held && held.mode !== 'review') return <>{notice}</>;
  if (!installed && off)
    return (
      <p role='status' className='rounded-lg bg-(--high) px-4 py-3 text-sm leading-5 text-(--sub)'>
        This app isn’t available on Google Play any more.
      </p>
    );
  if (!installed)
    return (
      <div className='space-y-3'>
        <button type='button' onClick={() => void install(app.id)} className={cn('w-full', big, filled, TAP)}>
          Install
        </button>
        {notice}
      </div>
    );
  return (
    <div className='space-y-3'>
      <div className='flex gap-3'>
        {canUninstall(app.id) && (
          <button type='button' onClick={() => void askUninstall(app.id)} className={cn(big, plain, TAP)}>
            Uninstall
          </button>
        )}
        <button
          type='button'
          onClick={() => (update ? void install(app.id) : openApp(app.id))}
          className={cn(big, filled, TAP)}
        >
          {update ? 'Update' : 'Open'}
        </button>
      </div>
      {notice}
    </div>
  );
}

function DetailsPage({
  app,
  apps,
  go,
  back,
  surface
}: Page & { app: StoreApp; back: () => void; surface: SurfaceProps['surface'] }): React.JSX.Element {
  const { progress, total } = useInstall(app);
  const wished = play.use((s) => s.wishlist.includes(app.id));
  const made = useMade(app.id);
  const page = counted.use((s) => s.byApp[app.id]);
  const url = `https://play.google.com/store/apps/details?id=${app.id}`;
  const sameMaker = topApps(apps).filter(
    (other) => other.store.developer === app.store.developer && other.id !== app.id
  );
  const similar = topApps(apps, categoryOf(app)).filter(
    (other) => other.id !== app.id && !sameMaker.includes(other)
  );
  const reviews = (app.store.reviews ?? '').replace(/ratings?/i, 'reviews');
  const facts: [React.ReactNode, string][] = [
    ...(app.store.rating
      ? ([
          [
            <span key='stars' className='flex items-center gap-0.5'>
              {rating(app)}
              <Icon name='star_fill' size={14} />
            </span>,
            /review/i.test(reviews) ? reviews : `${reviews} reviews`
          ]
        ] as [React.ReactNode, string][])
      : []),
    ...(app.store.downloads ? [[app.store.downloads, 'Downloads'] as [React.ReactNode, string]] : []),
    [<Icon key='age' name='verified_user' size={20} />, app.store.contentRating ?? 'Everyone']
  ];
  return (
    <>
      <header className='flex h-14 shrink-0 items-center px-1 @3xl:hidden'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <span className='flex-1' />
        <IconBtn icon='search' label='Search apps' onClick={() => go('/search')} />
        {surface === 'app' && canUninstall(app.id) && isInstalled(app.id) && (
          <IconBtn
            icon='info'
            label='App info in Settings'
            onClick={() => openApp('settings', `/apps/${app.id}`)}
          />
        )}
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-12'>
        <div className='px-6 @3xl:flex @3xl:justify-between @3xl:gap-14 @3xl:px-18 @3xl:pt-11'>
          <div className='min-w-0 flex-1'>
            <div className='flex gap-6'>
              <span className='@3xl:hidden'>
                <AppIcon app={app} size={72} progress={progress} />
              </span>
              <div className='min-w-0'>
                <h1 className='font-google text-2xl leading-8 font-medium break-words @3xl:text-[56px] @3xl:leading-16'>
                  {app.name}
                </h1>
                <button
                  type='button'
                  onClick={() => go(`/developer/${encodeURIComponent(app.store.developer)}`)}
                  className='block font-google text-base leading-6 font-medium text-(--primary) @3xl:mt-3'
                >
                  {app.store.developer}
                </button>
                {progress && (
                  <p className='pt-1 text-sm text-(--sub)' role='status'>
                    {statusText(progress, total)}
                  </p>
                )}
              </div>
            </div>
            <dl className='flex py-7 @3xl:py-8'>
              {facts.map(([value, label], i) => (
                <div
                  key={label}
                  className={cn(
                    'flex min-w-0 flex-col items-center justify-center gap-0.5 px-4 text-center first:pl-0',
                    i > 0 &&
                      'relative before:absolute before:top-1/2 before:left-0 before:h-6 before:w-px before:-translate-y-1/2 before:bg-(--line)'
                  )}
                >
                  <dd className='flex h-5 items-center font-google text-sm font-medium'>{value}</dd>
                  <dt className='text-xs leading-4 whitespace-nowrap text-(--sub)'>{label}</dt>
                </div>
              ))}
            </dl>
            <div className='@3xl:flex @3xl:items-center @3xl:gap-7'>
              <MainButtons app={app} />
              <div className='flex justify-center gap-7 pt-5 font-google text-sm font-medium text-(--primary) @3xl:pt-0'>
                <button
                  type='button'
                  onClick={() => void share({ url, title: app.name, text: `${app.name} on Google Play` })}
                  className='flex h-9 items-center gap-2.5'
                >
                  <Icon name='share' /> Share
                </button>
                {!isInstalled(app.id) && (
                  <button
                    type='button'
                    aria-pressed={wished}
                    onClick={() => toast(toggleWish(app.id) ? 'Added to wishlist' : 'Removed from wishlist')}
                    className='flex h-9 items-center gap-2.5'
                  >
                    <Icon name={wished ? 'bookmark_added_fill' : 'bookmark_add'} />{' '}
                    {wished ? 'On your wishlist' : 'Add to wishlist'}
                  </button>
                )}
              </div>
            </div>
          </div>
          <span className='hidden @3xl:block'>
            <AppIcon app={app} size={240} progress={progress} />
          </span>
        </div>

        {page?.screenshots && <Pictures list={page.screenshots} name={app.name} />}
        {made && <Owner app={app} />}
        <div className='@5xl:flex @5xl:gap-18 @5xl:pr-18'>
          <div className='min-w-0 flex-1'>
            <section className='px-6 pt-9 @3xl:px-18'>
              <Head onMore={() => go(`/details/${app.id}/about`)}>About this app</Head>
              <p className='line-clamp-5 pt-4 text-sm leading-5 text-(--sub)'>
                {app.store.summary.replace(/\.$/, '')}. {app.store.description.replace(/\s*\n\s*/g, ' ')}
              </p>
              <button
                type='button'
                onClick={() => go(`/category/${encodeURIComponent(categoryOf(app))}`)}
                className={cn(chipLook(false), 'mt-5')}
              >
                {categoryOf(app)}
              </button>
              {page?.screenshots && (
                <p className='pt-4 text-xs leading-4 text-(--sub)'>
                  Pictures and numbers are those of the real {app.name} on Google Play.
                </p>
              )}
            </section>
            <section className='px-6 pt-10 @3xl:px-18'>
              <Head onMore={() => go(`/details/${app.id}/safety`)}>Data safety</Head>
              <p className='pt-4 pb-4 text-sm leading-5 text-(--sub)'>
                What happens to your data in this world.
              </p>
              <SafetyFacts app={app} />
            </section>
            <Rate app={app} />
            <section className='px-6 pt-10 @3xl:px-18'>
              <Head onMore={() => go(`/details/${app.id}/reviews`)}>Ratings and reviews</Head>
              <div className='pt-4'>
                <Reviews app={app} onAll={() => go(`/details/${app.id}/reviews`)} />
              </div>
            </section>
          </div>
          <aside className='@5xl:w-[364px] @5xl:pt-9'>
            <div className='mx-6 mt-9 hidden items-center gap-4 rounded-2xl border border-(--line) p-5 @5xl:mx-0 @5xl:mt-0 @5xl:flex'>
              <Icon name='verified_user' size={36} />
              <span className='font-google text-xl'>{app.store.contentRating ?? 'Everyone'}</span>
            </div>
            {(
              [
                [
                  `More by ${app.store.developer}`,
                  sameMaker,
                  () => go(`/developer/${encodeURIComponent(app.store.developer)}`)
                ],
                ['Similar apps', similar, () => go(`/category/${encodeURIComponent(categoryOf(app))}`)]
              ] as [string, StoreApp[], () => void][]
            ).map(
              ([title, list, more]) =>
                list.length > 0 && (
                  <section key={title} className='px-6 pt-10 @3xl:px-18 @5xl:px-0'>
                    <Head onMore={more}>{title}</Head>
                    <div className='pt-2'>
                      {list.slice(0, 5).map((other) => (
                        <button
                          key={other.id}
                          type='button'
                          onClick={() => go(`/details/${other.id}`)}
                          className='flex w-full items-center gap-4 py-2 text-left'
                        >
                          <BrandLogo brand={other.brand} size={64} variant='tile' className={ICON_SHADOW} />
                          <span className='min-w-0'>
                            <span className='block truncate text-base leading-5'>{other.name}</span>
                            <span className='block truncate text-sm leading-5 text-(--sub)'>
                              {other.store.developer}
                            </span>
                            <Rating app={other} />
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )
            )}
          </aside>
        </div>
        {getBrand(app.brand)?.domain.includes('.') && (
          <section className='px-6 pt-10 @3xl:px-18'>
            <Head>App support</Head>
            <button
              type='button'
              onClick={() => openUrl(`https://${getBrand(app.brand)!.domain}`)}
              className='mt-2 flex h-14 items-center gap-5 text-left text-[15px]'
            >
              <Icon name='public' className='text-(--sub)' />
              <span>
                <span className='block'>Website</span>
                <span className='block text-sm text-(--sub)'>{getBrand(app.brand)!.domain}</span>
              </span>
            </button>
          </section>
        )}
      </div>
    </>
  );
}

function Rate({ app }: { app: StoreApp }): React.JSX.Element | null {
  const installed = os.use((s) => s.installed.includes(app.id));
  const mine = play.use((s) => s.mine[app.id]);
  const account = useAccount('google');
  const [draft, setDraft] = useState<{ stars: number; text: string }>();
  if (!installed || !account) return null;
  return (
    <section className='px-6 pt-10 @3xl:px-18'>
      <Head>{mine ? 'Your review' : 'Rate this app'}</Head>
      {mine ? (
        <div className='flex gap-4 pt-4'>
          <AccountPicture size={36} />
          <div className='min-w-0 flex-1'>
            <p className='text-sm'>{account.displayName}</p>
            <p className='flex items-center gap-2 pt-1 text-xs text-(--sub)'>
              <Stars value={mine.stars} /> {shortDate(mine.at)}
            </p>
            {mine.text && <p className='pt-2 text-sm break-words text-(--sub)'>{mine.text}</p>}
            <Btn className='-ml-3' onClick={() => setDraft({ stars: mine.stars, text: mine.text })}>
              Edit your review
            </Btn>
            <Btn
              onClick={() => {
                play.set((s) => void delete s.mine[app.id]);
                toast('Review deleted');
              }}
            >
              Delete
            </Btn>
          </div>
        </div>
      ) : (
        <>
          <p className='pt-1 text-sm text-(--sub)'>Tell others what you think</p>
          <div className='-ml-1.5 flex max-w-sm justify-between py-3'>
            <Stars value={0} size={38} onPick={(stars) => setDraft({ stars, text: '' })} />
          </div>
          <Btn className='-ml-3' onClick={() => setDraft({ stars: 5, text: '' })}>
            Write a review
          </Btn>
        </>
      )}
      <Alert
        open={!!draft}
        onClose={() => setDraft(undefined)}
        title={app.name}
        className={cn(LOOK, '[--surface:#fff]')}
        actions={
          <>
            <Btn onClick={() => setDraft(undefined)}>Cancel</Btn>
            <Btn
              look='filled'
              onClick={() => {
                if (!draft) return;
                rate(app.id, draft.stars, draft.text);
                setDraft(undefined);
                toast('Thanks for your feedback');
              }}
            >
              Post
            </Btn>
          </>
        }
      >
        <p>Reviews are public and carry your name, {account.displayName}.</p>
        <div className='flex justify-center py-3'>
          <Stars
            value={draft?.stars ?? 0}
            size={30}
            onPick={(stars) => setDraft((old) => ({ text: old?.text ?? '', stars }))}
          />
        </div>
        <textarea
          value={draft?.text ?? ''}
          maxLength={500}
          onChange={(event) => setDraft((old) => ({ stars: old?.stars ?? 5, text: event.target.value }))}
          aria-label='Describe your experience'
          placeholder='Describe your experience (optional)'
          className='h-28 w-full resize-none rounded border border-(--line) bg-transparent p-3 text-(--text) outline-none focus:border-(--primary)'
        />
        <p className='text-right text-xs'>{draft?.text.length ?? 0}/500</p>
      </Alert>
    </section>
  );
}

function Reviews({
  app,
  all,
  onAll
}: {
  app: StoreApp;
  all?: boolean;
  onAll?: () => void;
}): React.JSX.Element {
  const list = play.use((s) => s.reviews[app.id]);
  const state = writing.use((s) => s.apps[app.id]);
  const [stars, setStars] = useState(0);
  const spread = counted.use((s) => s.byApp[app.id]?.stars);
  const total = spread?.reduce((sum, n) => sum + n, 0);
  const bars = spread && total ? spread.map((n) => n / total) : histogram(list ?? []);
  // Only when somebody really reads them: every page of reviews costs a call.
  useEffect(() => {
    if (all && !list && !state) void writeReviews(app);
  }, [all, list, state, app]);
  const shown = (list ?? []).filter((review) => !stars || review.stars === stars).slice(0, all ? 20 : 3);
  return (
    <>
      <div className='flex items-center gap-8'>
        {app.store.rating ? (
          <div className='text-center'>
            <p className='font-google text-[56px] leading-16'>{rating(app)}</p>
            <Stars value={app.store.rating} />
            <p className='pt-1 text-xs text-(--sub)'>{app.store.reviews}</p>
          </div>
        ) : (
          !list && <p className='text-sm text-(--sub)'>This app has not been rated yet.</p>
        )}
        {(list || total) && (
          <div
            className='max-w-md flex-1'
            aria-label={total ? 'How the stars are spread' : 'Stars in the reviews below'}
          >
            {bars.map((share, i) => (
              <div key={i} className='flex items-center gap-3 text-xs text-(--sub)'>
                <span className='w-2'>{5 - i}</span>
                <span className='h-2.5 flex-1 overflow-hidden rounded-full bg-(--hair)'>
                  <span
                    className='block h-full rounded-full bg-(--primary)'
                    style={{ width: `${share * 100}%` }}
                  />
                </span>
              </div>
            ))}
            {!total && list && (
              <p className='pt-1 pl-5 text-[11px] text-(--sub)'>Of the {list.length} reviews shown here</p>
            )}
          </div>
        )}
      </div>
      {!list && (
        <div className='pt-5'>
          {state === 'busy' ? (
            <p className='flex items-center gap-3 text-sm text-(--sub)'>
              <Spinner variant='android' size={22} /> Loading reviews
            </p>
          ) : (
            <>
              {state && <p className='pb-2 text-sm text-(--sub)'>{state}</p>}
              <Btn look='outlined' onClick={() => void writeReviews(app)}>
                {state ? 'Try again' : 'Show reviews'}
              </Btn>
              {state?.includes('API key') && (
                <Btn className='ml-2' onClick={() => openApp('settings', '/claude')}>
                  Open Settings
                </Btn>
              )}
            </>
          )}
        </div>
      )}
      {list && all && (
        <div className='flex gap-2 overflow-x-auto pt-5 [scrollbar-width:none]'>
          {[0, 5, 4, 3, 2, 1].map((n) => (
            <button key={n} type='button' className={chipLook(stars === n)} onClick={() => setStars(n)}>
              {n ? `${n} star` : 'All'}
            </button>
          ))}
        </div>
      )}
      <ul>
        {shown.map((review) => (
          <li key={review.id} className='pt-6'>
            <div className='flex items-center gap-4'>
              <Avatar src={review.avatarUrl} name={review.name} size={32} />
              <span className='text-sm'>{review.name}</span>
            </div>
            <p className='flex items-center gap-2 pt-3 text-xs text-(--sub)'>
              <Stars value={review.stars} size={13} /> {shortDate(review.at, clock.now())}
            </p>
            <p className='pt-2 text-sm leading-5 whitespace-pre-wrap text-(--sub)'>{review.text}</p>
            <Answer app={app} reviewId={review.id} />
          </li>
        ))}
      </ul>
      {list && !shown.length && <p className='pt-6 text-sm text-(--sub)'>No review with this many stars.</p>}
      {list && (
        <p className='pt-5 text-xs text-(--sub)'>
          Written by invented people of this world, not by real users of {app.name}.
        </p>
      )}
      {list && onAll && (
        <Btn className='mt-2 -ml-3' onClick={onAll}>
          See all reviews
        </Btn>
      )}
    </>
  );
}
