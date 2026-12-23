import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp, openUrl, share, toast } from '@/os/api';
import { useNow } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { timeAgo } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { useMediaUrl } from '@/ui/media';
import { useAccount } from '@/world/accounts';
import { useHeld } from '@/world/levers';
import { record } from '@/world/journal';
import { AccountPicture, Btn, Empty, Icon, IconBtn, M3, More, TAP } from '../../shared/kit';
import { parseRoute, routeTo } from '../../shared/route';
import {
  alsoFits,
  channelMeant,
  clockText,
  countChannel,
  countVideo,
  dayLabel,
  fillResults,
  interleave,
  loadVideo,
  noteSearch,
  noteWatched,
  searchVideos,
  short,
  toggleChannel,
  toggleIn,
  topicsOf,
  videoIdOf,
  youtube
} from '../videos';
import { changed, inThisWorld, listed } from '../changed';
import { videoRef } from '../talk';
import { Comments, CommentsCard } from './comments';
import { BellButton, CastButton, Notifications } from './bell';
import { Player } from './player';
import { Shorts, ShortsMark } from './shorts';
import { Community, Studio, useBoss } from './studio';
import type { SurfaceProps } from '@/contracts/module';
import type { IconName } from '../../shared/kit';
import type { Video } from '../videos';
import type { Stuck } from './player';

const LOOK = cn(
  M3,
  'font-roboto! [--page:#FFFFFF]! [--surface:#FFFFFF]! [--text:#0F0F0F]! [--sub:#606060]! [--line:#D3D3D3]! [--hair:#E5E5E5]! [--high:#F2F2F2]! [--primary:#065FD4]!',
  'dark:[--page:#0F0F0F]! dark:[--surface:#212121]! dark:[--text:#F1F1F1]! dark:[--sub:#AAAAAA]! dark:[--line:#303030]! dark:[--hair:#272727]! dark:[--high:#272727]! dark:[--primary:#3EA6FF]!'
);
type Go = SurfaceProps['navigate'];

const watchPath = (id: string): string => `/watch?v=${id}`;
const linkOf = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

export default function YouTube({ path, host, navigate, back }: SurfaceProps): React.JSX.Element {
  const { pathname, segments, query } = parseRoute(path);
  const first = segments[0] ?? '';
  const id = videoIdOf(host === 'youtu.be' ? `https://youtu.be${path}` : path);
  const term = pathname === '/results' ? (query.get('search_query') ?? query.get('q') ?? '') : '';
  const [searching, setSearching] = useState(false);
  const list = query.get('list');

  let page: React.ReactNode;
  let tab = '';
  if (id)
    page = (
      <Watch
        key={id}
        id={id}
        start={Number(/\d+/.exec(query.get('t') ?? '')?.[0] ?? 0) || undefined}
        go={navigate}
      />
    );
  else if (first === 'shorts' && !id)
    [page, tab] = [
      <Shorts key='shorts' go={navigate} share={shareVideo} Subscribe={SubscribeButton} />,
      'shorts'
    ];
  else if (term) page = <Results key={term} term={term} go={navigate} />;
  else if (first.startsWith('@') || first === 'channel' || first === 'c' || first === 'user')
    page = (
      <Channel
        key={pathname}
        path={first.startsWith('@') ? `/${first}` : `/${first}/${segments[1] ?? ''}`}
        go={navigate}
      />
    );
  else if (pathname === '/feed/subscriptions')
    [page, tab] = [<Subscriptions key='subs' go={navigate} />, 'subs'];
  else if (pathname === '/feed/you' || pathname === '/feed/library')
    [page, tab] = [<You key='you' go={navigate} />, 'you'];
  else if (pathname === '/feed/notifications') page = <Notifications key='news' go={navigate} />;
  else if (pathname === '/feed/history') page = <History key='history' go={navigate} />;
  else if (pathname === '/playlist' && (list === 'WL' || list === 'LL'))
    page = <List key={list} kind={list === 'WL' ? 'later' : 'liked'} go={navigate} />;
  else [page, tab] = [<Home key='home' go={navigate} onSearch={() => setSearching(true)} />, 'home'];

  const nav: [string, string, IconName, IconName, string][] = [
    ['home', 'Home', 'home', 'home_fill', '/'],
    ['shorts', 'Shorts', 'play_arrow', 'play_arrow_fill', '/shorts'],
    ['subs', 'Subscriptions', 'subscriptions', 'subscriptions_fill', '/feed/subscriptions'],
    ['you', 'You', 'account_circle', 'account_circle_fill', '/feed/you']
  ];
  return (
    <div className={cn(LOOK, '@container relative flex h-full flex-col bg-(--page)')}>
      <Header
        term={term}
        root={tab !== '' && !id}
        searching={searching}
        setSearching={setSearching}
        go={navigate}
        back={back}
        hideOnPhone={!!id || tab === 'shorts'}
      />
      <div className='flex min-h-0 flex-1'>
        {!id && (
          <nav className='hidden w-[72px] shrink-0 flex-col items-center gap-1 pt-2 @3xl:flex'>
            {nav.map(([key, label, icon, on, to]) => (
              <button
                key={key}
                type='button'
                aria-current={tab === key ? 'page' : undefined}
                onClick={() => navigate(to)}
                className={cn('flex w-16 flex-col items-center gap-1.5 rounded-xl py-3.5 text-[10px]', TAP)}
              >
                {key === 'shorts' ? <ShortsMark on={tab === key} /> : <Icon name={tab === key ? on : icon} />}
                {label}
              </button>
            ))}
          </nav>
        )}
        <main className='min-w-0 flex-1'>{page}</main>
      </div>
      {!id && (
        <nav className='flex h-13 shrink-0 border-t border-(--hair) @3xl:hidden'>
          {nav.map(([key, label, icon, on, to]) => (
            <button
              key={key}
              type='button'
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => navigate(to, { replace: true })}
              className={cn('flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px]', TAP)}
            >
              {key === 'you' ? (
                <AccountPicture size={24} />
              ) : key === 'shorts' ? (
                <ShortsMark on={tab === key} />
              ) : (
                <Icon name={tab === key ? on : icon} />
              )}
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

function Wordmark(): React.JSX.Element {
  return (
    <span className='flex items-center gap-1'>
      <BrandLogo brand='youtube' size={29} />
      <span className='origin-left scale-x-[0.86] text-[21px] leading-none font-bold tracking-[-1.1px]'>
        YouTube
      </span>
    </span>
  );
}

function Header({
  term,
  root,
  searching,
  setSearching,
  go,
  back,
  hideOnPhone
}: {
  term: string;
  root: boolean;
  searching: boolean;
  setSearching: (on: boolean) => void;
  go: Go;
  back: () => void;
  hideOnPhone: boolean;
}): React.JSX.Element {
  const [text, setText] = useState(term);
  const [shown, setShown] = useState(term);
  if (shown !== term) {
    setShown(term);
    setText(term);
  }
  const [focus, setFocus] = useState(false);
  const recent = youtube.use((s) => s.searches);
  const query = useDeferredValue(text.trim());
  const [ideas, setIdeas] = useState<{ query: string; list: string[] }>({ query: '', list: [] });
  useEffect(() => {
    if (query.length < 2 || !(focus || searching)) return;
    let gone = false;
    const timer = setTimeout(
      () =>
        void mirror.suggest(query).then(
          (list) => !gone && setIdeas({ query, list }),
          () => undefined
        ),
      180
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query, focus, searching]);
  const search = (wanted: string): void => {
    const clean = wanted.trim();
    if (!clean) return;
    const id = /youtu/.test(clean) ? videoIdOf(clean) : null;
    setSearching(false);
    setFocus(false);
    (document.activeElement as HTMLElement | null)?.blur();
    if (id) return go(watchPath(id));
    setText(clean);
    go(routeTo('/results', { search_query: clean }));
  };
  const past = recent
    .filter((item) => item.toLowerCase().startsWith(query.toLowerCase()))
    .slice(0, query ? 3 : 10);
  const list: [string, IconName][] = [
    ...past.map((item): [string, IconName] => [item, 'history']),
    ...(query && ideas.query && query.startsWith(ideas.query.slice(0, 2))
      ? ideas.list.filter((item) => !past.includes(item)).slice(0, 8)
      : []
    ).map((item): [string, IconName] => [item, 'search'])
  ];
  const rows = (
    <ul>
      {list.map(([item, icon]) => (
        <li key={item} className='group flex items-center'>
          <button
            type='button'
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => search(item)}
            className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-5 px-4 text-left text-base', TAP)}
          >
            <Icon name={icon} size={22} className='text-(--sub)' /> <span className='truncate'>{item}</span>
          </button>
          {icon === 'history' && (
            <button
              type='button'
              onPointerDown={(event) => event.preventDefault()}
              onClick={() =>
                youtube.set((s) => void (s.searches = s.searches.filter((other) => other !== item)))
              }
              className='px-4 text-sm text-(--primary)'
            >
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
  const field = (auto: boolean, className: string): React.JSX.Element => (
    <input
      autoFocus={auto}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      placeholder={auto ? 'Search YouTube' : 'Search'}
      aria-label='Search YouTube'
      enterKeyHint='search'
      className={cn(
        'min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--sub)',
        className
      )}
    />
  );
  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    search(text);
  };
  return (
    <>
      <header
        className={cn('h-14 shrink-0 items-center px-2 @3xl:flex @3xl:px-4', hideOnPhone ? 'hidden' : 'flex')}
      >
        {root ? null : <IconBtn icon='arrow_back' label='Back' onClick={back} className='@3xl:hidden' />}
        <button
          type='button'
          aria-label='YouTube Home'
          onClick={() => go('/')}
          className={cn('rounded-lg px-2 py-1', !root && 'hidden @3xl:block')}
        >
          <Wordmark />
        </button>
        <form
          role='search'
          onSubmit={submit}
          className='relative mx-auto hidden w-full max-w-[600px] items-center px-6 @3xl:flex'
        >
          <span
            className={cn(
              'flex h-10 flex-1 items-center rounded-l-full border border-(--line) pl-4',
              focus && 'border-(--primary)'
            )}
          >
            {field(false, '')}
            {text && <IconBtn icon='close' label='Clear' size={36} onClick={() => setText('')} />}
          </span>
          <button
            type='submit'
            aria-label='Search'
            className='grid h-10 w-16 place-items-center rounded-r-full border border-l-0 border-(--line) bg-(--high)'
          >
            <Icon name='search' />
          </button>
          {focus && list.length > 0 && (
            <div className='absolute inset-x-6 top-12 z-30 rounded-xl bg-(--surface) py-3 shadow-xl ring-1 ring-(--hair)'>
              {rows}
            </div>
          )}
        </form>
        {term && !searching ? (
          <button
            type='button'
            onClick={() => setSearching(true)}
            className='h-9 min-w-0 flex-1 truncate rounded-full bg-(--high) px-4 text-left text-[15px] @3xl:hidden'
          >
            {term}
          </button>
        ) : (
          <span className='flex-1 @3xl:hidden' />
        )}
        <CastButton />
        <BellButton go={go} />
        <IconBtn icon='search' label='Search' onClick={() => setSearching(true)} className='@3xl:hidden' />
        <button
          type='button'
          aria-label='You'
          onClick={() => go('/feed/you')}
          className={cn('hidden rounded-full @3xl:block', TAP)}
        >
          <AccountPicture />
        </button>
      </header>
      {searching && (
        <div className='absolute inset-0 z-40 flex flex-col bg-(--page) @3xl:hidden'>
          <form role='search' onSubmit={submit} className='flex h-14 items-center pr-3'>
            <IconBtn icon='arrow_back' label='Close search' onClick={() => setSearching(false)} />
            <span className='flex h-10 min-w-0 flex-1 items-center rounded-full bg-(--high) pl-4'>
              {field(true, '')}
              {text && <IconBtn icon='close' label='Clear' size={40} onClick={() => setText('')} />}
            </span>
          </form>
          <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>{rows}</div>
        </div>
      )}
    </>
  );
}

/* ----------------------------------------------------- video cards ----------------------------------------------- */

const thumbOf = (id: string, big = false): string =>
  `https://i.ytimg.com/vi/${id}/${big ? 'hq720' : 'hqdefault'}.jpg`;

function Thumbnail({
  id,
  className,
  big
}: {
  id: string;
  className?: string;
  big?: boolean;
}): React.JSX.Element {
  const progress = youtube.use((s) => s.progress[id]);
  const seconds = youtube.use((s) => s.videos[id]?.seconds);
  const length = progress?.of || seconds;
  const own = changed.use((s) => s.videos[id]?.thumbnail);
  const picture = useMediaUrl(own);
  const [plain, setPlain] = useState(!big);
  return (
    <span className={cn('relative block aspect-video shrink-0 overflow-hidden bg-(--high)', className)}>
      <img
        src={picture ?? thumbOf(id, !plain)}
        alt=''
        loading='lazy'
        onError={() => setPlain(true)}
        // The stand-in for deleted videos is much smaller than any real picture.
        onLoad={({ currentTarget }) => {
          if (!own && currentTarget.naturalWidth <= 120)
            youtube.set((s) => void (s.videos[id] && (s.videos[id].gone = true)));
        }}
        className='size-full object-cover'
      />
      {!!length && (
        <span className='absolute right-2 bottom-2 rounded bg-black/70 px-1 text-xs leading-[18px] font-medium text-white'>
          {clockText(length)}
        </span>
      )}
      {!!progress?.of && progress.at > 3 && (
        <span className='absolute inset-x-0 bottom-0 h-1 bg-white/40'>
          <span
            className='block h-full bg-[#FF0033]'
            style={{ width: `${(progress.at / progress.of) * 100}%` }}
          />
        </span>
      )}
    </span>
  );
}

function ChannelFace({ video, size }: { video: Video; size: number }): React.JSX.Element {
  const picture = youtube.use((s) => s.about[video.channelPath]?.picture);
  return <Avatar name={video.channel || 'YouTube'} src={picture} size={size} />;
}

const meta = ({ channel, views, publishedAt }: Video): string =>
  [channel, views && `${views} views`, publishedAt && timeAgo(publishedAt, { style: 'long' })]
    .filter(Boolean)
    .join(' • ');

function VideoMenu({
  video,
  extra
}: {
  video: Video;
  extra?: { label: string; icon: IconName; run: () => void };
}): React.JSX.Element {
  const later = youtube.use((s) => s.later.includes(video.id));
  const boss = useBoss(video.channelPath);
  const [studio, setStudio] = useState(false);
  return (
    <>
      <More
        size={40}
        label={`More about ${video.title}`}
        items={[
          {
            label: later ? 'Remove from Watch later' : 'Save to Watch later',
            icon: <Icon name='watch_later' />,
            onSelect: () =>
              toast(toggleIn('later', video.id) ? 'Saved to Watch later' : 'Removed from Watch later')
          },
          { label: 'Share', icon: <Icon name='share' />, onSelect: () => shareVideo(video) },
          ...(boss
            ? [{ label: 'Edit video', icon: <Icon name='edit' />, onSelect: () => setStudio(true) }]
            : []),
          extra
            ? { label: extra.label, icon: <Icon name={extra.icon} />, onSelect: extra.run }
            : {
                label: 'Not interested',
                icon: <Icon name='block' />,
                onSelect: () => {
                  youtube.set((s) => void s.hidden.unshift(video.id));
                  toast('Video removed', {
                    label: 'Undo',
                    run: () =>
                      youtube.set((s) => void (s.hidden = s.hidden.filter((other) => other !== video.id)))
                  });
                }
              }
        ]}
      />
      {studio && <Studio video={video} onClose={() => setStudio(false)} />}
    </>
  );
}
/** The video as its owner left it in this world. */
const useLaid = (video: Video): Video => {
  const change = changed.use((s) => s.videos[video.id]);
  return inThisWorld(video, change);
};
const shareVideo = (video: Video): void => void share({ title: video.title, url: linkOf(video.id) });

/** Big picture above, as in the feed. */
function Card({ video: real, go }: { video: Video; go: Go }): React.JSX.Element {
  const video = useLaid(real);
  const open = (): void => go(watchPath(video.id));
  return (
    <article className='pb-4 @3xl:pb-7'>
      <button type='button' aria-label={video.title} onClick={open} className='block w-full'>
        <Thumbnail id={video.id} big className='w-full @3xl:rounded-xl' />
      </button>
      <div className='flex gap-3 pt-3 pl-3 @3xl:pl-0'>
        <button
          type='button'
          aria-label={video.channel}
          disabled={!video.channelPath}
          onClick={() => go(video.channelPath)}
          className='self-start rounded-full'
        >
          <ChannelFace video={video} size={36} />
        </button>
        <button type='button' onClick={open} className='min-w-0 flex-1 self-start text-left'>
          <span className='line-clamp-2 text-[15px] leading-[21px] font-medium @3xl:text-base @3xl:leading-[22px]'>
            {video.title}
          </span>
          <span className='block pt-0.5 text-xs leading-[18px] text-(--sub) @3xl:text-sm @3xl:leading-5'>
            {meta(video)}
          </span>
        </button>
        <span className='-mt-2'>
          <VideoMenu video={video} />
        </span>
      </div>
    </article>
  );
}

/** Small picture on the left, as in lists and beside the player. */
function Row({
  video: real,
  go,
  wide,
  note,
  extra
}: {
  video: Video;
  go: Go;
  wide?: boolean;
  note?: string;
  extra?: { label: string; icon: IconName; run: () => void };
}): React.JSX.Element {
  const video = useLaid(real);
  return (
    <article className='flex items-start'>
      <button
        type='button'
        onClick={() => go(watchPath(video.id))}
        className={cn('flex min-w-0 flex-1 gap-3 py-1.5 text-left', wide && '@3xl:gap-4 @3xl:py-2')}
      >
        <Thumbnail
          id={video.id}
          big={wide}
          className={cn('w-40 rounded-lg', wide && '@3xl:w-[42cqw] @3xl:max-w-[500px] @3xl:rounded-xl')}
        />
        <span className='min-w-0 flex-1'>
          <span
            className={cn(
              'line-clamp-3 text-sm leading-5 font-medium',
              wide && '@3xl:line-clamp-2 @3xl:text-lg @3xl:leading-[26px] @3xl:font-normal'
            )}
          >
            {video.title}
          </span>
          <span className='line-clamp-2 pt-0.5 text-xs leading-[18px] text-(--sub)'>
            {note ?? meta(video)}
          </span>
          {wide && (
            <span className='hidden @3xl:block'>
              <span className='flex items-center gap-2 py-3 text-xs text-(--sub)'>
                <ChannelFace video={video} size={24} /> {video.channel}
              </span>
              <span className='line-clamp-2 text-xs leading-[18px] text-(--sub)'>{video.text}</span>
            </span>
          )}
        </span>
      </button>
      <VideoMenu video={video} extra={extra} />
    </article>
  );
}

const Loading = (): React.JSX.Element => (
  <div aria-label='Loading' className='grid animate-pulse grid-cols-1 gap-4 @3xl:grid-cols-3 @3xl:px-6'>
    {Array.from({ length: 6 }, (_, i) => (
      <div key={i}>
        <div className='aspect-video bg-(--high) @3xl:rounded-xl' />
        <div className='flex gap-3 p-3 @3xl:px-0'>
          <div className='size-9 rounded-full bg-(--high)' />
          <div className='flex-1 space-y-2'>
            <div className='h-4 w-4/5 rounded bg-(--high)' />
            <div className='h-3 w-1/2 rounded bg-(--high)' />
          </div>
        </div>
      </div>
    ))}
  </div>
);

const Offline = ({ onRetry }: { onRetry: () => void }): React.JSX.Element => (
  <Empty icon='cloud_off' title='Connect to the internet'>
    You’re offline, or the search can’t be reached right now.
    <Btn look='outlined' className='mt-4' onClick={onRetry}>
      Retry
    </Btn>
  </Empty>
);

const PILL = cn(
  'flex h-9 shrink-0 items-center gap-2 rounded-full bg-(--high) px-4 text-sm font-medium',
  TAP
);
const Chip = ({
  on,
  children,
  onClick
}: {
  on: boolean;
  children: React.ReactNode;
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      'h-8 shrink-0 rounded-lg px-3 text-sm font-medium whitespace-nowrap',
      on ? 'bg-(--text) text-(--page)' : 'bg-(--high)'
    )}
  >
    {children}
  </button>
);

/** Answers for several questions at once; each arrives when it is there. */
function useFeeds(
  topics: string[],
  quick = true
): { lists: Record<string, Video[] | null>; retry: () => void } {
  const [lists, setLists] = useState<Record<string, Video[] | null>>({});
  const [attempt, setAttempt] = useState(0);
  const key = topics.join('\n');
  useEffect(() => {
    let gone = false;
    for (const topic of key.split('\n').filter(Boolean))
      void searchVideos(topic, quick).then((list) => !gone && setLists((old) => ({ ...old, [topic]: list })));
    return () => void (gone = true);
  }, [key, attempt, quick]);
  const dead = youtube.use((s) =>
    Object.values(s.videos)
      .filter((video) => video.gone)
      .map((video) => video.id)
      .join()
  );
  const changes = changed.use((s) => s.videos);
  const alive = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(lists).map(([topic, list]) => [
          topic,
          list?.filter(({ id }) => !dead.includes(id) && listed(changes[id])) ?? null
        ])
      ),
    [lists, dead, changes]
  );
  return {
    lists: alive,
    retry: () => {
      setLists({});
      setAttempt(attempt + 1);
    }
  };
}

/* -------------------------------------------------------- pages -------------------------------------------------- */

const SCROLL = 'thin-scrollbar h-full overflow-y-auto';

function Home({ go, onSearch }: { go: Go; onSearch: () => void }): React.JSX.Element {
  // The feed stays as it was opened: it does not jump around while a video is watched.
  const [topics] = useState(() => topicsOf(youtube.get()));
  const hidden = youtube.use((s) => s.hidden);
  const [topic, setTopic] = useState('');
  const { lists, retry } = useFeeds(topics);
  const [seen] = useState(
    () =>
      new Set(
        youtube
          .get()
          .history.slice(0, 40)
          .map(({ id }) => id)
      )
  );
  const [around] = useState(() =>
    Object.values(youtube.get().videos).filter((video) => video.channel && !video.gone)
  );
  if (!topics.length)
    return (
      <div className={cn(SCROLL, 'px-4 pt-8')}>
        <section className='mx-auto max-w-[700px] rounded-xl p-6 text-center shadow-[0_4px_32px_rgb(0_0_0/0.1)] dark:bg-(--surface)'>
          <h1 className='text-2xl leading-8 font-bold'>Try searching to get started</h1>
          <p className='pt-1 text-sm'>Start watching videos to help us build a feed of videos you’ll love.</p>
          <Btn look='outlined' className='mt-4 @3xl:hidden' icon='search' onClick={onSearch}>
            Search
          </Btn>
        </section>
      </div>
    );
  const known = topics.filter((item) => lists[item] !== undefined);

  // Videos met along the way come last, once every question is answered.
  const mixed = interleave(
    [...topics.map((item) => lists[item] ?? []), known.length === topics.length ? around : []],
    new Set(hidden)
  );
  const unseen = mixed.filter(({ id }) => !seen.has(id));
  const videos = topic
    ? (lists[topic] ?? []).filter(({ id }) => !hidden.includes(id))
    : unseen.length
      ? unseen
      : mixed;
  return (
    <div className={SCROLL}>
      <div className='sticky top-0 z-10 flex gap-3 overflow-x-auto bg-(--page) px-3 py-3 [scrollbar-width:none] @3xl:px-6'>
        <Chip on={!topic} onClick={() => setTopic('')}>
          All
        </Chip>
        {topics.map((item) => (
          <Chip key={item} on={topic === item} onClick={() => setTopic(item)}>
            {item}
          </Chip>
        ))}
      </div>
      {!videos.length && known.length < topics.length && <Loading />}
      {!videos.length &&
        known.length === topics.length &&
        (known.some((item) => lists[item]) ? (
          <Empty icon='video_library' title='Nothing new right now'>
            Search for something else to widen your feed.
          </Empty>
        ) : (
          <Offline onRetry={retry} />
        ))}
      <Grid videos={videos} go={go} />
    </div>
  );
}

const Grid = ({ videos, go }: { videos: Video[]; go: Go }): React.JSX.Element => (
  <div className='grid grid-cols-1 @3xl:grid-cols-3 @3xl:gap-x-4 @3xl:px-6'>
    {videos.map((video) => (
      <Card key={video.id} video={video} go={go} />
    ))}
  </div>
);

function Results({ term, go }: { term: string; go: Go }): React.JSX.Element {
  const topics = useMemo(() => [term], [term]);
  const { lists, retry } = useFeeds(topics, false);
  useEffect(() => noteSearch(term), [term]);
  const history = youtube.use((s) => s.history);
  const [fresh, setFresh] = useState(false);
  const all = lists[term];
  const more = youtube.use((s) => (all ? alsoFits(s, term, all) : []));
  const numbers = youtube.use((s) => s.videos);
  const meant = youtube.use((s) => channelMeant(s, term));
  const about = youtube.use((s) => (meant ? s.about[meant] : undefined));
  useEffect(() => {
    if (all) void fillResults(term, all);
  }, [all, term]);
  const videos = all
    ?.concat(more)
    .map((video) => numbers[video.id] ?? video)
    .filter(({ id }) => !fresh || !history.some((item) => item.id === id));
  return (
    <div className={SCROLL}>
      <div className='flex gap-3 px-3 py-3 @3xl:px-6'>
        <Chip on={!fresh} onClick={() => setFresh(false)}>
          All
        </Chip>
        <Chip on={fresh} onClick={() => setFresh(true)}>
          Unwatched
        </Chip>
      </div>
      {all === undefined && <Loading />}
      {all === null && <Offline onRetry={retry} />}
      {videos?.length === 0 && (
        <Empty icon='search_off' title='No results found'>
          Try different keywords, or paste the link of a video into the search.
          <Btn
            look='outlined'
            className='mt-4'
            onClick={() => openUrl(`https://www.google.com/search?q=${encodeURIComponent(`${term} video`)}`)}
          >
            Search the web
          </Btn>
        </Empty>
      )}
      {videos && meant && about && (
        <div className='border-b border-(--line) px-3 py-4 @3xl:px-6'>
          <ChannelLine path={meant} name={about.name} go={go} />
        </div>
      )}
      <div className='pb-8 @3xl:hidden'>
        {videos?.map((video) => (
          <Card key={video.id} video={video} go={go} />
        ))}
      </div>
      <div className='hidden px-6 pt-1 pb-8 @3xl:block'>
        {videos?.map((video) => (
          <Row key={video.id} video={video} go={go} wide />
        ))}
      </div>
    </div>
  );
}

function Watch({ id, start, go }: { id: string; start?: number; go: Go }): React.JSX.Element {
  const known = youtube.use((s) => s.videos[id]);
  const { liked, disliked, later } = youtube.use((s) => ({
    liked: s.liked.includes(id),
    disliked: s.disliked.includes(id),
    later: s.later.includes(id)
  }));
  const [gone, setGone] = useState(false);
  const [more, setMore] = useState(false);
  const [over, setOver] = useState(false);
  const [stuck, setStuck] = useState<Stuck>();
  const [resume] = useState(() => start ?? youtube.get().progress[id]?.at ?? 0);
  const change = changed.use((s) => s.videos[id]);
  const video = inThisWorld(known ?? { id, title: '', channel: '', channelPath: '', text: '' }, change);
  const boss = useBoss(video.channelPath);
  const [studio, setStudio] = useState(false);
  const [talking, setTalking] = useState(false);
  const noted = useRef(false);
  useEffect(() => {
    let left = false;
    void loadVideo(id).then((found) => {
      if (left) return;
      if (!found) return setGone(true);
      void countVideo(id);
      if (noted.current) return;
      noted.current = true;
      noteWatched(id);
      if (found.title)
        record({
          text: `The player watched "${found.title}"${found.channel && ` by ${found.channel}`} on YouTube.`,
          weight: 0.03,
          mine: true,
          key: `youtube:${id}`
        });
    });
    return () => void (left = true);
  }, [id]);
  const related = useMemo(
    () =>
      video.title
        ? [
            video.title
              .split(/[|(\[–-]/)[0]
              .trim()
              .split(/\s+/)
              .slice(0, 7)
              .join(' '),
            video.channel
          ].filter(Boolean)
        : [],
    [video.title, video.channel]
  );
  const { lists } = useFeeds(related);
  const next = interleave(
    related.map((topic) => lists[topic] ?? []),
    new Set([id])
  );
  if (gone || change?.state === 'deleted' || (change?.state === 'private' && !boss))
    return (
      <div className='flex h-full flex-col'>
        <div className='flex h-14 items-center @3xl:hidden'>
          <IconBtn icon='arrow_back' label='Back' onClick={() => go('/')} />
        </div>
        <Empty icon='report' title='Video unavailable'>
          {change?.state === 'private'
            ? 'This is a private video.'
            : change?.state
              ? `This video was removed by ${video.channel || 'its owner'} in this world.`
              : 'This video isn’t available anymore.'}
          <Btn look='outlined' className='mt-4' onClick={() => go('/')}>
            Go to home
          </Btn>
        </Empty>
      </div>
    );
  return (
    <div className='flex h-full flex-col @3xl:block @3xl:overflow-y-auto'>
      <div className='min-h-0 @max-3xl:flex @max-3xl:h-full @max-3xl:flex-col @3xl:mx-auto @3xl:grid @3xl:max-w-[1700px] @3xl:grid-cols-[minmax(0,1fr)_402px] @3xl:gap-6 @3xl:px-6 @3xl:pt-3 @3xl:pb-8'>
        <div className='contents @3xl:block'>
          <div className='relative aspect-video max-h-[70cqh] w-full shrink-0 overflow-hidden bg-black @3xl:rounded-xl'>
            <Player
              id={id}
              title={video.title}
              start={resume}
              onEnd={() => setOver(true)}
              onStuck={setStuck}
            />
            {stuck && (
              <div className='absolute inset-0 grid place-items-center bg-[#0F0F0F] p-6 text-center text-white'>
                <div>
                  <p className='text-base font-medium'>
                    {stuck === 'refused'
                      ? 'YouTube does not play this video here'
                      : 'YouTube has not started this video here'}
                  </p>
                  <p className='pt-1 text-sm opacity-80'>
                    {stuck === 'refused'
                      ? 'Its owner may allow it on YouTube only, or not in this country.'
                      : 'The connection may be slow.'}
                  </p>
                  <span className='flex justify-center gap-2 pt-4 text-sm font-medium'>
                    {stuck === 'slow' && (
                      <button
                        type='button'
                        onClick={() => setStuck(undefined)}
                        className='h-9 rounded-full bg-white/20 px-4'
                      >
                        Keep waiting
                      </button>
                    )}
                    <a
                      href={linkOf(id)}
                      target='_blank'
                      rel='noreferrer'
                      className='grid h-9 place-items-center rounded-full bg-white px-4 text-black'
                    >
                      Open on YouTube
                    </a>
                  </span>
                </div>
              </div>
            )}
            {over && next[0] && (
              <div className='absolute right-3 bottom-14 flex max-w-[80%] items-center gap-3 rounded-xl bg-black/85 p-2 pr-3 text-white'>
                <button
                  type='button'
                  onClick={() => go(watchPath(next[0].id))}
                  className='flex min-w-0 items-center gap-3 text-left'
                >
                  <Thumbnail id={next[0].id} className='w-24 rounded-lg' />
                  <span className='min-w-0'>
                    <span className='block text-xs opacity-80'>Up next</span>
                    <span className='line-clamp-2 text-sm font-medium'>{next[0].title}</span>
                  </span>
                </button>
                <IconBtn icon='close' label='Close' size={36} onClick={() => setOver(false)} />
              </div>
            )}
          </div>
          <div className='contents @3xl:block'>
            {talking && !change?.commentsOff && (
              <div className='min-h-0 flex-1 @3xl:hidden'>
                <Comments
                  room={videoRef(id)}
                  channel={video.channel}
                  original={linkOf(id)}
                  onClose={() => setTalking(false)}
                />
              </div>
            )}
            <div
              className={cn(
                'thin-scrollbar min-h-0 @max-3xl:flex-1 @max-3xl:overflow-y-auto',
                talking && !change?.commentsOff && '@max-3xl:hidden'
              )}
            >
              <section className='px-3 pt-3 @3xl:px-0'>
                <h1 className='text-lg leading-6 font-bold @3xl:text-xl @3xl:leading-7'>
                  {video.title || 'YouTube video'}
                </h1>
                <Numbers video={video} />
                <div className='flex flex-wrap items-center gap-3 pt-3'>
                  {video.channel && <ChannelLine path={video.channelPath} name={video.channel} go={go} />}
                  <span className='hidden flex-1 @3xl:block' />
                  <div className='-mx-3 flex w-[calc(100%+24px)] gap-2 overflow-x-auto px-3 [scrollbar-width:none] @3xl:mx-0 @3xl:w-auto @3xl:px-0'>
                    <span className='flex shrink-0 rounded-full bg-(--high)'>
                      <button
                        type='button'
                        aria-label='Like'
                        aria-pressed={liked}
                        onClick={() => toggleIn('liked', id)}
                        className={cn(
                          'flex h-9 items-center gap-2 rounded-l-full border-r border-(--line) pr-3 pl-4 text-sm font-medium',
                          TAP
                        )}
                      >
                        <Icon name={liked ? 'thumb_up_fill' : 'thumb_up'} size={20} />{' '}
                        {video.counts?.likes
                          ? short(video.counts.likes + (liked ? 1 : 0))
                          : liked
                            ? 'Liked'
                            : 'Like'}
                      </button>
                      <button
                        type='button'
                        aria-label='Dislike'
                        aria-pressed={disliked}
                        onClick={() => toggleIn('disliked', id)}
                        className={cn('h-9 rounded-r-full pr-4 pl-3', TAP)}
                      >
                        <Icon name={disliked ? 'thumb_down_fill' : 'thumb_down'} size={20} />
                      </button>
                    </span>
                    <button type='button' onClick={() => shareVideo(video)} className={PILL}>
                      <Icon name='share' size={20} /> Share
                    </button>
                    <button
                      type='button'
                      aria-pressed={later}
                      onClick={() =>
                        toast(toggleIn('later', id) ? 'Saved to Watch later' : 'Removed from Watch later')
                      }
                      className={PILL}
                    >
                      <Icon name={later ? 'bookmark_fill' : 'bookmark'} size={20} />{' '}
                      {later ? 'Saved' : 'Save'}
                    </button>
                    {boss && (
                      <button type='button' onClick={() => setStudio(true)} className={PILL}>
                        <Icon name='edit' size={20} /> Edit video
                      </button>
                    )}
                  </div>
                </div>
                {video.text && (
                  <div className='mt-3 rounded-xl bg-(--high) p-3 text-sm leading-5'>
                    <p className={cn('break-words', !more && 'line-clamp-3')}>{video.text}</p>
                    {video.text.length > 150 && (
                      <button type='button' onClick={() => setMore(!more)} className='pt-1 font-medium'>
                        {more ? 'Show less' : '...more'}
                      </button>
                    )}
                  </div>
                )}
                {studio && <Studio video={video} onClose={() => setStudio(false)} />}
                {change && (
                  <p className='pt-3 text-xs text-(--sub)'>
                    {change.state ? `${change.state === 'private' ? 'Private' : 'Unlisted'}. ` : ''}Changed by
                    its owner in this world.
                  </p>
                )}
                {change?.commentsOff ? (
                  <p className='pt-4 text-sm text-(--sub)'>Comments are turned off.</p>
                ) : (
                  video.title && (
                    <>
                      <CommentsCard room={videoRef(id)} onOpen={() => setTalking(true)} />
                      <Below>
                        <Comments room={videoRef(id)} channel={video.channel} original={linkOf(id)} />
                      </Below>
                    </>
                  )
                )}
              </section>
              <div className='pt-4 pb-6 @3xl:hidden'>
                {next.map((other) => (
                  <Card key={other.id} video={other} go={go} />
                ))}
              </div>
            </div>
          </div>
        </div>
        <aside className='hidden @3xl:block'>
          {next.map((other) => (
            <Row key={other.id} video={other} go={go} />
          ))}
          {!next.length && related.some((topic) => lists[topic] === undefined) && (
            <p className='text-sm text-(--sub)'>Looking for related videos</p>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Only on a wide screen, and only once somebody has scrolled there: nobody writes for a page nobody reads. */
function Below({ children }: { children: React.ReactNode }): React.JSX.Element {
  const mark = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!mark.current || seen) return;
    const watch = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true));
    watch.observe(mark.current);
    return () => watch.disconnect();
  }, [seen]);
  return (
    <div ref={mark} className='hidden min-h-40 @3xl:block'>
      {seen && children}
    </div>
  );
}

/** '1.2M views  3 weeks ago'; touched, the exact number and the day. */
function Numbers({ video: { views, counts, publishedAt: at } }: { video: Video }): React.JSX.Element | null {
  const [exact, setExact] = useState(false);
  const now = useNow(60_000);
  if (!views) return null;
  return (
    <button
      type='button'
      aria-label='Exact numbers'
      onClick={() => setExact(!exact)}
      className='block pt-1 text-left text-xs text-(--sub)'
    >
      {exact && counts ? counts.views.toLocaleString('en-US') : views} views
      {at && (
        <span className='pl-2'>
          {exact
            ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
            : timeAgo(at, { now, style: 'long' })}
        </span>
      )}
    </button>
  );
}

function SubscribeButton({ path, name }: { path: string; name: string }): React.JSX.Element {
  const on = youtube.use((s) => s.channels.some((channel) => channel.path === path));
  const account = useAccount('google');
  return (
    <button
      type='button'
      aria-pressed={on}
      onClick={() => {
        if (!account)
          return toast('Sign in to subscribe', {
            label: 'Sign in',
            run: () => openUrl('https://accounts.google.com/', { preferApp: true })
          });
        const now = toggleChannel(path, name);
        toast(
          now ? 'Subscription added' : 'Subscription removed',
          now ? undefined : { label: 'Undo', run: () => void toggleChannel(path, name) }
        );
      }}
      className={cn(
        'h-9 shrink-0 rounded-full px-4 text-sm font-medium',
        on ? 'bg-(--high)' : 'bg-(--text) text-(--page)',
        TAP
      )}
    >
      {on ? 'Subscribed' : 'Subscribe'}
    </button>
  );
}

function ChannelLine({ path, name, go }: { path: string; name: string; go: Go }): React.JSX.Element {
  const about = youtube.use((s) => s.about[path]);
  return (
    <div className='flex min-w-0 items-center gap-3 @max-3xl:w-full'>
      <button
        type='button'
        onClick={() => go(path)}
        className='flex min-w-0 items-center gap-3 text-left @max-3xl:flex-1'
      >
        <Avatar name={name} src={about?.picture} size={36} />
        <span className='min-w-0 @max-3xl:flex @max-3xl:items-center @max-3xl:gap-2'>
          <span className='block truncate text-[15px] font-medium @3xl:text-base'>{name}</span>
          {about?.subscribers && (
            <span className='shrink-0 text-xs text-(--sub)'>
              {about.subscribers}
              <span className='hidden @3xl:inline'> subscribers</span>
            </span>
          )}
        </span>
      </button>
      <SubscribeButton path={path} name={name} />
    </div>
  );
}

function Channel({ path, go }: { path: string; go: Go }): React.JSX.Element {
  const name =
    youtube.use(
      (s) =>
        s.channels.find((channel) => channel.path === path)?.name ??
        Object.values(s.videos).find((video) => video.channelPath === path)?.channel ??
        s.about[path]?.name
    ) ?? path.replace(/^\/@?/, '');
  const about = youtube.use((s) => s.about[path]);
  useEffect(() => void countChannel(path), [path]);
  const topics = useMemo(() => [name], [name]);
  const { lists, retry } = useFeeds(topics);
  const mine = useBoss(path);
  const { videos: changes, channels } = changed.use();
  const laid = channels[path];
  const own = youtube.use((s) => {
    const latest = (s.about[path]?.latest ?? []).flatMap((id) => s.videos[id] ?? []);
    const there = new Set(latest);
    return [
      ...latest,
      ...Object.values(s.videos).filter((video) => video.channelPath === path && !there.has(video))
    ].filter(({ id }) => listed(changes[id]) || (mine && changes[id]?.state !== 'deleted'));
  });
  const others = (lists[name] ?? []).filter((video) => video.channelPath !== path);
  const held = useHeld('video', [path.replace(/^\/@?/, ''), name]);
  if (held?.mode === 'gone')
    return (
      <div className={SCROLL}>
        <Empty icon='video_library' title='This account has been terminated'>
          {held.said} <SimMark provenance='simulated' />
        </Empty>
      </div>
    );
  return (
    <div className={SCROLL}>
      <header className='flex items-center gap-4 px-4 pt-4 pb-5 @3xl:gap-6 @3xl:px-6'>
        <Avatar name={name} src={laid?.picture ?? about?.picture} size={80} />
        <div className='min-w-0'>
          <h1 className='text-2xl leading-8 font-bold break-words @3xl:text-4xl @3xl:leading-[46px]'>
            {name}
          </h1>
          <p className='pb-3 text-sm text-(--sub)'>
            {[
              path.startsWith('/@') ? path.slice(1) : 'YouTube channel',
              about?.subscribers && `${about.subscribers} subscribers`,
              about?.videos && `${about.videos} videos`
            ]
              .filter(Boolean)
              .join(' • ')}
          </p>
          {(laid?.about ?? about?.about) && (
            <p className='mb-3 line-clamp-2 text-sm text-(--sub)'>{laid?.about ?? about?.about}</p>
          )}
          <SubscribeButton path={path} name={name} />
        </div>
      </header>
      <Community path={path} name={name} picture={about?.picture} boss={mine} />
      <h2 className='border-b border-(--hair) px-4 pb-3 text-base font-medium @3xl:px-6'>Videos</h2>
      <div className='pt-3'>
        {!own.length && lists[name] === undefined && <Loading />}
        {!own.length && lists[name] === null && <Offline onRetry={retry} />}
        {!own.length && lists[name] && (
          <Empty icon='video_library' title='No videos of this channel found'>
            The web search knows only some of what is on YouTube.
          </Empty>
        )}
        <Grid videos={own} go={go} />
        {others.length > 0 && (
          <>
            <h2 className='px-4 py-3 text-lg font-bold @3xl:px-6'>Related</h2>
            <Grid videos={others} go={go} />
          </>
        )}
      </div>
    </div>
  );
}

function Subscriptions({ go }: { go: Go }): React.JSX.Element {
  const channels = youtube.use((s) => s.channels);
  const videos = youtube.use((s) => s.videos);
  const topics = useMemo(() => channels.slice(0, 8).map(({ name }) => name), [channels]);
  const { lists } = useFeeds(topics);
  if (!channels.length)
    return (
      <Empty icon='subscriptions' title='Don’t miss new videos'>
        Subscribe to a channel on its page or below a video, and its videos show up here.
      </Empty>
    );
  const own = interleave(
    channels.map(({ path }) => Object.values(videos).filter((video) => video.channelPath === path)),
    new Set()
  );
  return (
    <div className={SCROLL}>
      <ul className='flex gap-4 overflow-x-auto px-4 py-3 [scrollbar-width:none] @3xl:px-6'>
        {channels.map(({ path, name }) => (
          <li key={path}>
            <button
              type='button'
              onClick={() => go(path)}
              className='flex w-17 flex-col items-center gap-1.5 text-xs text-(--sub)'
            >
              <Avatar name={name} src={youtube.get().about[path]?.picture} size={56} />
              <span className='w-full truncate text-center'>{name}</span>
            </button>
          </li>
        ))}
      </ul>
      {!own.length && topics.some((topic) => lists[topic] === undefined) && <Loading />}
      <Grid videos={own} go={go} />
    </div>
  );
}

function You({ go }: { go: Go }): React.JSX.Element {
  const account = useAccount('google');
  const s = youtube.use();
  const recent = s.history.flatMap(({ id }) => s.videos[id] ?? []).slice(0, 12);
  const row = (icon: IconName, label: string, count: number, to: string): React.JSX.Element => (
    <button
      key={label}
      type='button'
      onClick={() => go(to)}
      className={cn('flex h-14 w-full items-center gap-5 px-4 text-left text-[15px] @3xl:px-6', TAP)}
    >
      <Icon name={icon} /> <span className='flex-1'>{label}</span>{' '}
      <span className='text-sm text-(--sub)'>{count}</span>
    </button>
  );
  return (
    <div className={SCROLL}>
      <header className='flex items-center gap-4 px-4 py-4 @3xl:px-6'>
        <AccountPicture size={72} />
        <div className='min-w-0'>
          <h1 className='truncate text-2xl font-bold'>{account?.displayName ?? 'You'}</h1>
          <button
            type='button'
            onClick={() =>
              openUrl(account ? 'https://myaccount.google.com/' : 'https://accounts.google.com/', {
                preferApp: true
              })
            }
            className='text-sm text-(--sub)'
          >
            {account ? `${account.email} · Google Account` : 'Sign in to subscribe to channels'}
          </button>
        </div>
      </header>
      <div className='flex items-center justify-between px-4 @3xl:px-6'>
        <h2 className='text-lg font-bold'>History</h2>
        {recent.length > 0 && (
          <button
            type='button'
            onClick={() => go('/feed/history')}
            className='h-8 rounded-full border border-(--line) px-3 text-xs font-medium'
          >
            View all
          </button>
        )}
      </div>
      {recent.length ? (
        <div className='flex gap-3 overflow-x-auto px-4 pt-3 pb-4 [scrollbar-width:none] @3xl:px-6'>
          {recent.map((video) => (
            <button
              key={video.id}
              type='button'
              onClick={() => go(watchPath(video.id))}
              className='w-40 shrink-0 text-left'
            >
              <Thumbnail id={video.id} className='w-40 rounded-lg' />
              <span className='line-clamp-2 pt-2 text-sm leading-[18px] font-medium'>{video.title}</span>
              <span className='block truncate text-xs text-(--sub)'>{video.channel}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className='px-4 pt-2 pb-4 text-sm text-(--sub) @3xl:px-6'>Videos you watch show up here.</p>
      )}
      <div className='border-t border-(--hair) pt-2'>
        {row('watch_later', 'Watch later', s.later.length, '/playlist?list=WL')}
        {row('thumb_up', 'Liked videos', s.liked.length, '/playlist?list=LL')}
        {row('subscriptions', 'Subscriptions', s.channels.length, '/feed/subscriptions')}
      </div>
      <button
        type='button'
        onClick={() => openApp('settings', '/apps/youtube')}
        className={cn(
          'flex h-14 w-full items-center gap-5 border-t border-(--hair) px-4 text-left text-[15px] @3xl:px-6',
          TAP
        )}
      >
        <Icon name='settings' /> App settings
      </button>
    </div>
  );
}

function History({ go }: { go: Go }): React.JSX.Element {
  const { history, videos } = youtube.use((s) => ({ history: s.history, videos: s.videos }));
  const [text, setText] = useState('');
  const now = useNow(60_000);
  const wanted = text.trim().toLowerCase();
  const shown = history.filter(
    ({ id }) => videos[id] && `${videos[id].title} ${videos[id].channel}`.toLowerCase().includes(wanted)
  );
  const days = Map.groupBy(shown, ({ at }) => dayLabel(at, now));
  return (
    <div className={SCROLL}>
      <div className='flex items-center gap-2 px-4 pt-3 @3xl:px-6'>
        <h1 className='flex-1 text-2xl font-bold @3xl:text-4xl'>History</h1>
        {history.length > 0 && (
          <More
            items={[
              {
                label: 'Clear all watch history',
                icon: <Icon name='delete' />,
                onSelect: () => {
                  const old = youtube.get().history;
                  youtube.set((s) => void (s.history = []));
                  toast('Watch history cleared', {
                    label: 'Undo',
                    run: () => youtube.set((s) => void (s.history = old))
                  });
                }
              }
            ]}
          />
        )}
      </div>
      {history.length > 0 && (
        <label className='mx-4 mt-3 flex h-10 max-w-md items-center gap-3 rounded-full bg-(--high) px-4 @3xl:mx-6'>
          <Icon name='search' size={20} />
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Search watch history'
            aria-label='Search watch history'
            className='min-w-0 flex-1 bg-transparent text-[15px] outline-none'
          />
        </label>
      )}
      {!shown.length && <Empty icon='history' title={wanted ? 'Nothing found' : 'This list has no videos'} />}
      {[...days].map(([day, items]) => (
        <section key={day} className='px-3 pt-4 @3xl:max-w-4xl @3xl:px-6'>
          <h2 className='px-1 pb-1 text-lg font-bold'>{day}</h2>
          {items.map(({ id }) => (
            <Row
              key={id}
              video={videos[id]}
              go={go}
              extra={{
                label: 'Remove from watch history',
                icon: 'delete',
                run: () => youtube.set((s) => void (s.history = s.history.filter((item) => item.id !== id)))
              }}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

function List({ kind, go }: { kind: 'later' | 'liked'; go: Go }): React.JSX.Element {
  const { ids, videos } = youtube.use((s) => ({ ids: s[kind], videos: s.videos }));
  const title = kind === 'later' ? 'Watch later' : 'Liked videos';
  const list = ids.flatMap((id) => videos[id] ?? []);
  return (
    <div className={SCROLL}>
      <h1 className='px-4 pt-3 text-2xl font-bold @3xl:px-6 @3xl:text-4xl'>{title}</h1>
      <p className='px-4 pb-3 text-sm text-(--sub) @3xl:px-6'>
        {list.length} {list.length === 1 ? 'video' : 'videos'} · Private
      </p>
      {!list.length && (
        <Empty icon={kind === 'later' ? 'watch_later' : 'thumb_up'} title='No videos in this playlist yet' />
      )}
      <div className='px-3 pb-8 @3xl:max-w-4xl @3xl:px-6'>
        {list.map((video) => (
          <Row
            key={video.id}
            video={video}
            go={go}
            extra={{
              label: `Remove from ${title}`,
              icon: 'delete',
              run: () => void toggleIn(kind, video.id)
            }}
          />
        ))}
      </div>
    </div>
  );
}
