import { useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { DAY, useNow } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { openUrl, share } from '@/os/api';
import { SkyIcon, useWeather } from '@/os/shell/weather';
import { usePlayer } from '@/world/player';
import { timeAgo } from '@/ui/format';
import { useSize } from '@/ui/gestures';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import { cluster, coverageQuery } from '../../news/cluster';
import { isFollowed, news, toggleFollow, toggleSaved } from '../../news/state';
import { outlets } from '../../press/outlets';
import { press } from '../../press/state';
import { copyLink } from '../browser/actions';
import { articleStory, asStory } from '../browser/discover';
import { sourceIcon, StoryPicture } from '../browser/story-card';
import { GoogleLogo } from '../google-logo';
import { Icon } from '../icon';
import { AppsMenu } from '../search/apps-menu';
import { SignIn } from '../search/home';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { Follow } from '../../news/state';
import type { Story } from '../browser/story-card';

const TOPICS: [id: string, label: string][] = [
  ['NATION', 'U.S.'],
  ['WORLD', 'World'],
  ['LOCAL', 'Local'],
  ['BUSINESS', 'Business'],
  ['TECHNOLOGY', 'Technology'],
  ['ENTERTAINMENT', 'Entertainment'],
  ['SPORTS', 'Sports'],
  ['SCIENCE', 'Science'],
  ['HEALTH', 'Health']
];

interface PageProps {
  go: (path: string) => void;
  read: (url: string) => void;
  country: string;
  wide: boolean;
}

const coverage = (story: Story): string =>
  `/stories?q=${encodeURIComponent(coverageQuery(story.title))}&title=${encodeURIComponent(story.title)}`;

const Source = ({ story, size = 14 }: { story: Story; size?: number }): React.JSX.Element => (
  <span className='flex min-w-0 items-center gap-1.5 text-xs font-medium text-[#1f1f1f]'>
    <img src={sourceIcon(story)} alt='' width={size} height={size} className='rounded-[3px]' />
    <span className='truncate'>{story.source}</span>
  </span>
);

function Options({ story, go }: { story: Story; go: PageProps['go'] }): React.JSX.Element {
  const { saved, follows } = news.use((s) => ({
    saved: s.saved.some(({ url }) => url === story.url),
    follows: s.follows
  }));
  const source: Follow = { kind: 'source', key: story.domain ?? story.source, label: story.source };
  return (
    <Menu
      align='end'
      label={`Options for ${story.title}`}
      className='w-72 rounded-lg bg-white py-2 font-google text-[#1f1f1f] shadow-[0_4px_16px_rgb(0_0_0/0.22)]'
      itemClassName='flex min-h-11 items-center gap-4 px-4 text-sm focus:bg-black/5'
      trigger={
        <button
          aria-label='More options'
          className='grid size-9 shrink-0 place-items-center rounded-full text-[#5f6368] hover:bg-black/5'
        >
          <Icon name='more_vert' size={20} />
        </button>
      }
      items={[
        {
          label: saved ? 'Remove from saved' : 'Save for later',
          icon: <Icon name={saved ? 'bookmark_fill' : 'bookmark'} size={20} />,
          onSelect: () => toggleSaved(story)
        },
        {
          label: 'Share',
          icon: <Icon name='share' size={20} />,
          onSelect: () => void share({ url: story.url, title: story.title, text: story.title })
        },
        {
          label: 'Copy link',
          icon: <Icon name='link' size={20} />,
          onSelect: () => void copyLink(story.url)
        },
        {
          label: isFollowed(follows, source) ? `Unfollow ${story.source}` : `Follow ${story.source}`,
          icon: <Icon name='star' size={20} />,
          onSelect: () => toggleFollow(source)
        },
        {
          label: `Go to ${story.source}`,
          icon: <Icon name='newsmode' size={20} />,
          onSelect: () =>
            go(
              `/sources/${story.domain ?? encodeURIComponent(story.source)}?name=${encodeURIComponent(story.source)}`
            )
        }
      ]}
    />
  );
}

const When = ({ story }: { story: Story }): React.JSX.Element => (
  <span className='text-xs leading-4 text-[#5f6368]'>{timeAgo(story.at, { style: 'long' })}</span>
);

/** Phone and side lists: words left, picture right. */
function Row({
  story,
  read,
  go,
  big
}: { story: Story; big?: boolean } & Pick<PageProps, 'read' | 'go'>): React.JSX.Element {
  return (
    <article className='flex flex-col gap-1.5 py-4'>
      <Source story={story} size={16} />
      <button className='flex w-full gap-4 text-left' onClick={() => read(story.url)}>
        <span
          className={cn(
            'min-w-0 flex-1 text-[#1f1f1f] hover:underline',
            big ? 'text-lg leading-6 font-medium' : 'text-base leading-[22px]'
          )}
        >
          {story.title}
        </span>
        <StoryPicture url={story.imageUrl} className='size-[72px] shrink-0 rounded-lg' />
      </button>
      <span className='flex h-6 items-center justify-between'>
        <When story={story} />
        <Options story={story} go={go} />
      </span>
    </article>
  );
}

/** One event: its first report large, others beside or below it. */
function Lead({
  group,
  wide,
  read,
  go,
  fetchMore
}: { group: Story[]; fetchMore: boolean } & PageProps): React.JSX.Element {
  const [story, ...known] = group;
  const query = coverageQuery(story.title);
  const { data } = useMirror(
    () => (fetchMore && known.length < 3 && query ? mirror.news({ query, limit: 6 }) : null),
    [fetchMore, query, known.length]
  );
  const others = [
    ...known,
    ...(data ?? []).map(asStory).filter(({ at }) => Math.abs(at - story.at) < 3 * DAY)
  ]
    .filter(
      (one, i, all) =>
        one.title !== story.title &&
        one.source !== story.source &&
        all.findIndex((other) => other.source === one.source) === i
    )
    .slice(0, 3);
  const more = (
    <button
      onClick={() => go(coverage(story))}
      className={cn(
        'flex h-10 items-center justify-center gap-2 rounded-full bg-[#f2f2f2] px-5 font-google text-sm font-medium text-[#1f1f1f] hover:bg-[#e8e8e8]',
        wide && 'mt-3 w-full'
      )}
    >
      <Icon name='full_coverage' size={20} className='text-[#004a77]' />
      {wide ? 'See more headlines & perspectives' : 'See more'}
    </button>
  );
  if (!wide)
    return (
      <article className='py-4'>
        <button className='block w-full text-left' onClick={() => read(story.url)}>
          <StoryPicture url={story.imageUrl} className='mb-3 h-[190px] w-full rounded-lg' />
          <Source story={story} size={16} />
          <span className='mt-1.5 block text-xl leading-[26px] font-medium text-[#1f1f1f]'>
            {story.title}
          </span>
        </button>
        <p className='mt-1.5'>
          <When story={story} />
        </p>
        <div className='mt-3 flex items-center justify-between'>
          {more}
          <Options story={story} go={go} />
        </div>
      </article>
    );
  return (
    <article className='border-b border-[#dadce0] py-4 last:border-0'>
      <div className='grid grid-cols-[280px_1fr] gap-x-6'>
        <div>
          <button className='block w-full text-left hover:underline' onClick={() => read(story.url)}>
            <StoryPicture url={story.imageUrl} className='mb-3 h-[168px] w-full rounded-xl' />
            <Source story={story} />
            <span className='mt-1.5 block text-xl leading-[26px] text-[#1f1f1f]'>{story.title}</span>
          </button>
          <p className='mt-1 flex h-8 items-center justify-between'>
            <When story={story} />
            <Options story={story} go={go} />
          </p>
        </div>
        {others.length ? (
          <ul className='space-y-5'>
            {others.map((one) => (
              <li key={one.id} className='flex gap-2'>
                <button className='min-w-0 flex-1 text-left' onClick={() => read(one.url)}>
                  <Source story={one} />
                  <span className='mt-1 line-clamp-3 text-[15px] leading-5 text-[#444746] hover:underline'>
                    {one.title}
                  </span>
                  <span className='mt-1 block'>
                    <When story={one} />
                  </span>
                </button>
                <Options story={one} go={go} />
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-[15px] leading-6 text-[#444746]'>{story.snippet}</p>
        )}
      </div>
      {more}
    </article>
  );
}

const Card = ({ children, className }: { children: ReactNode; className?: string }): React.JSX.Element => (
  <section className={cn('bg-white px-4 @3xl:rounded-[18px]', className)}>{children}</section>
);

const Head = ({
  label,
  onClick,
  colour = '#1867dc'
}: {
  label: string;
  onClick?: () => void;
  colour?: string;
}): React.JSX.Element => (
  <h2
    className='border-b border-[#dadce0] py-4 text-2xl leading-8 font-medium @3xl:text-xl @3xl:leading-[26px] @3xl:font-normal'
    style={{ color: colour }}
  >
    {onClick ? (
      <button className='flex items-center gap-1' onClick={onClick}>
        {label} <Icon name='chevron_right' size={24} />
      </button>
    ) : (
      label
    )}
  </h2>
);

const Wait = (): React.JSX.Element => (
  <div className='grid h-72 place-items-center'>
    <Spinner size={32} />
  </div>
);
const Sorry = ({ text, onRetry }: { text: string; onRetry?: () => void }): React.JSX.Element => (
  <div className='flex flex-col items-center gap-3 px-8 py-20 text-center text-[#444746]'>
    <Icon name='newsmode' size={48} className='text-[#a8c7fa]' />
    <p className='max-w-sm text-base'>{text}</p>
    {onRetry && (
      <button
        onClick={onRetry}
        className='h-10 rounded-full bg-[#0b57d0] px-5 text-sm font-medium text-white'
      >
        Try again
      </button>
    )}
  </div>
);

const useWorld = (): Story[] => press.use((s) => ({ articles: s.articles })).articles.map(articleStory);

/** What newsrooms of this world wrote. Apart from the real news at all times, and it says what it is. */
function FromThisWorld({ go, read, all }: PageProps & { all?: boolean }): React.JSX.Element | null {
  const stories = useWorld();
  if (!stories.length && !all) return null;
  return (
    <Card className={cn(!all && 'mt-2 border-l-4 border-[#e37400] @3xl:mt-0')}>
      <Head label='From this world' colour='#b06000' onClick={all ? undefined : () => go('/this-world')} />
      <p className='pt-3 text-[13px] leading-5 text-[#5f6368]'>
        Simulated. Written by AI about what happened in this game. The publications are invented; where a real
        one is named, it did not publish the story.
      </p>
      {stories.length ? (
        <div className='divide-y divide-[#e3e3e3]'>
          {stories.slice(0, all ? 60 : 3).map((story) => (
            <Row key={story.id} story={story} read={read} go={go} />
          ))}
        </div>
      ) : (
        <Sorry text='Nobody has written about this world yet. Do something worth a headline.' />
      )}
      {all && (
        <div className='border-t border-[#dadce0] py-4'>
          <p className='text-sm font-medium'>The publications</p>
          <ul className='mt-2 grid gap-2 @2xl:grid-cols-2'>
            {outlets().map((outlet) => (
              <li key={outlet.id}>
                <button
                  className='flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-black/4'
                  onClick={() => read(`https://${outlet.domain}/`)}
                >
                  <img src={sourceIcon({ domain: outlet.domain })} alt='' className='size-9 rounded-md' />
                  <span>
                    <span className='block text-sm font-medium'>{outlet.name}</span>
                    <span className='block text-xs text-[#5f6368]'>{outlet.motto}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function LocalWeather({ read }: Pick<PageProps, 'read'>): React.JSX.Element | null {
  const { weather, temperature } = useWeather();
  if (!weather) return null;
  return (
    <button
      className='flex min-h-[76px] items-center gap-4 py-2 rounded-[18px] bg-white px-4 text-left'
      onClick={() => read('https://www.google.com/search?q=weather')}
    >
      <SkyIcon code={weather.code} isDay={weather.isDay} size={44} />
      <span>
        <span className='block text-xs text-[#444746]'>Your local weather</span>
        <span className='block text-2xl leading-7'>{temperature}</span>
      </span>
      <span className='flex gap-4 text-xs text-[#444746]'>
        {weather.daily.slice(0, 4).map((day, i) => (
          <span key={day.at} className='flex flex-col items-center gap-0.5'>
            {i ? new Date(day.at + 43_200_000).toLocaleDateString('en-US', { weekday: 'short' }) : 'Today'}
            <SkyIcon code={day.code} isDay size={22} />
            <span className='font-medium text-[#1f1f1f]'>
              {Math.round(temperature.endsWith('F') ? day.maxC * 1.8 + 32 : day.maxC)}°
            </span>
          </span>
        ))}
      </span>
    </button>
  );
}

function Feed({
  load,
  deps,
  label,
  follow,
  ...props
}: PageProps & {
  load: () => ReturnType<typeof mirror.news>;
  deps: unknown[];
  label: string;
  follow?: Follow;
}): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(load, deps);
  const { follows } = news.use((s) => ({ follows: s.follows }));
  const groups = useMemo(() => cluster((data ?? []).map(asStory)), [data]);
  const followed = follow && isFollowed(follows, follow);
  return (
    <div className='mx-auto w-full max-w-[720px] @3xl:py-8'>
      <div className='flex items-center gap-4 bg-white px-4 pt-5 pb-2 @3xl:bg-transparent @3xl:px-0 @3xl:pb-6'>
        <h1 className='flex-1 text-[26px] leading-8 font-medium @3xl:text-[32px] @3xl:leading-10 @3xl:font-normal'>
          {label}
        </h1>
        {follow && (
          <button
            aria-pressed={followed}
            onClick={() => toggleFollow(follow)}
            className={cn(
              'flex h-9 items-center gap-1.5 rounded-full border px-4 text-sm font-medium',
              followed ? 'border-transparent bg-[#c2e7ff] text-[#004a77]' : 'border-[#747775] text-[#0b57d0]'
            )}
          >
            <Icon name={followed ? 'star_fill' : 'star'} size={18} />
            {followed ? 'Following' : 'Follow'}
          </button>
        )}
      </div>
      {loading && !data ? (
        <Wait />
      ) : groups.length ? (
        <Card className={cn(!props.wide && 'divide-y divide-[#e3e3e3]')}>
          {groups
            .slice(0, 30)
            .map((group, i) =>
              props.wide || !i ? (
                <Lead key={group[0].id} group={group} fetchMore={i < 2} {...props} />
              ) : (
                <Row key={group[0].id} story={group[0]} big read={props.read} go={props.go} />
              )
            )}
        </Card>
      ) : (
        <Sorry
          text={failed ? 'The news cannot be reached right now.' : 'No stories found.'}
          onRetry={failed ? reload : undefined}
        />
      )}
    </div>
  );
}

function Home(props: PageProps): React.JSX.Element {
  const { country, go, read, wide } = props;
  const now = useNow(60_000);
  const player = usePlayer();
  const city = player?.home.city;
  const { follows } = news.use((s) => ({ follows: s.follows }));
  const top = useMirror(() => mirror.news({ countryCode: country, limit: 40 }), [country]);
  const local = useMirror(
    () => (city ? mirror.news({ query: city, countryCode: country, limit: 8 }) : null),
    [city, country]
  );
  const interests = follows.filter(({ kind }) => kind !== 'source').slice(0, 3);
  const wanted = interests.length
    ? interests
    : [
        { kind: 'topic', key: 'TECHNOLOGY', label: 'Technology' },
        { kind: 'topic', key: 'BUSINESS', label: 'Business' }
      ];
  const picks = useMirror(
    () =>
      Promise.all(
        wanted.map(({ kind, key }) =>
          mirror.news({
            ...(kind === 'topic' ? { topic: key } : { query: key }),
            countryCode: country,
            limit: 5
          })
        )
      ),
    [JSON.stringify(wanted), country]
  );
  const groups = useMemo(() => cluster((top.data ?? []).map(asStory)), [top.data]);
  if (top.loading && !top.data) return <Wait />;
  const picked = (picks.data ?? []).flatMap((list) => list.slice(0, interests.length ? 3 : 4)).map(asStory);
  const world = <FromThisWorld {...props} />;
  if (!groups.length)
    return (
      <>
        {world}
        <Sorry text='The news cannot be reached right now.' onRetry={top.reload} />
      </>
    );
  return (
    <div className='mx-auto max-w-[1040px] @3xl:py-6'>
      <div className='hidden items-end justify-between pb-5 @3xl:flex'>
        <div>
          <h1 className='text-[28px] leading-8'>Your briefing</h1>
          <p className='text-sm text-[#5f6368]'>
            {new Date(now).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>
        <LocalWeather read={read} />
      </div>
      <div className='grid items-start gap-2 bg-[#e3e3e3] @3xl:grid-cols-[minmax(0,688px)_minmax(0,1fr)] @3xl:gap-4 @3xl:bg-transparent'>
        <Card>
          <Head label='Top stories' onClick={() => go('/topics/TOP')} />
          <div className={cn(!wide && 'divide-y divide-[#e3e3e3]')}>
            {groups.slice(0, wide ? 5 : 1).map((group, i) => (
              <Lead key={group[0].id} group={group} fetchMore={i < 3} {...props} />
            ))}
            {!wide &&
              groups
                .slice(1, 6)
                .map((group) => <Row key={group[0].id} story={group[0]} big read={read} go={go} />)}
          </div>
        </Card>
        <div className='grid gap-2 @3xl:gap-4'>
          {world}
          {!!local.data?.length && (
            <Card>
              <Head label={city ?? 'Local'} colour='#00758c' onClick={() => go('/topics/LOCAL')} />
              <div className='divide-y divide-[#e3e3e3]'>
                {local.data.slice(0, 3).map((item) => (
                  <Row key={item.url} story={asStory(item)} read={read} go={go} />
                ))}
              </div>
            </Card>
          )}
          {picked.length > 0 && (
            <Card>
              <Head label='Picks for you' colour='#592fd0' onClick={() => go('/foryou')} />
              <div className='divide-y divide-[#e3e3e3]'>
                {picked.slice(0, 5).map((story) => (
                  <Row key={story.id} story={story} read={read} go={go} />
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
      <div className='mt-2 @3xl:mt-8'>
        <h2 className='hidden pb-4 text-[28px] leading-8 @3xl:block'>More news</h2>
        <div className='bg-white px-4 @3xl:grid @3xl:grid-cols-3 @3xl:gap-x-8 @3xl:rounded-[18px]'>
          {groups.slice(wide ? 5 : 6, 24).map((group) => (
            <div key={group[0].id} className='border-b border-[#e3e3e3]'>
              <Row story={group[0]} read={read} go={go} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ForYou(props: PageProps): React.JSX.Element {
  const { follows } = news.use((s) => ({ follows: s.follows }));
  const mine: Follow[] = follows.length
    ? follows.slice(0, 6)
    : [
        { kind: 'topic', key: 'TECHNOLOGY', label: 'Technology' },
        { kind: 'topic', key: 'SCIENCE', label: 'Science' }
      ];
  return (
    <>
      <Feed
        {...props}
        label='For you'
        deps={[JSON.stringify(mine)]}
        load={async () => {
          const lists = await Promise.all(
            mine.map(({ kind, key }) =>
              mirror.news({
                ...(kind === 'topic' ? { topic: key } : { query: kind === 'source' ? `site:${key}` : key }),
                countryCode: props.country,
                limit: 10
              })
            )
          );
          return Array.from({ length: 10 }, (_, i) => lists.flatMap((list) => list[i] ?? [])).flat();
        }}
      />
      {!follows.length && (
        <p className='mx-auto max-w-[720px] px-4 pb-8 text-sm text-[#5f6368]'>
          Follow topics, searches and sources with the star, and this page fills with them.
        </p>
      )}
    </>
  );
}

function Following({ go, read }: PageProps): React.JSX.Element {
  const { follows, saved } = news.use((s) => ({ follows: s.follows, saved: s.saved }));
  const pathOf = ({ kind, key, label }: Follow): string =>
    kind === 'topic'
      ? `/topics/${key}`
      : kind === 'search'
        ? `/search?q=${encodeURIComponent(key)}`
        : `/sources/${key}?name=${encodeURIComponent(label)}`;
  const list = (title: string, kind: Follow['kind'], empty: string): React.JSX.Element => {
    const mine = follows.filter((one) => one.kind === kind);
    return (
      <Card className='mb-2 pb-3 @3xl:mb-4'>
        <Head label={title} />
        {mine.length ? (
          <ul className='pt-2'>
            {mine.map((one) => (
              <li key={one.key} className='flex min-h-12 items-center gap-3'>
                <button className='flex-1 py-2 text-left text-base' onClick={() => go(pathOf(one))}>
                  {one.label}
                </button>
                <button
                  aria-label={`Unfollow ${one.label}`}
                  className='grid size-10 place-items-center text-[#1a73e8]'
                  onClick={() => toggleFollow(one)}
                >
                  <Icon name='star_fill' size={22} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className='pt-3 text-sm text-[#5f6368]'>{empty}</p>
        )}
      </Card>
    );
  };
  return (
    <div className='mx-auto w-full max-w-[720px] @3xl:py-8'>
      <h1 className='bg-white px-4 pt-5 text-[26px] leading-8 font-medium @3xl:bg-transparent @3xl:px-0 @3xl:pb-6 @3xl:text-[32px] @3xl:font-normal'>
        Following
      </h1>
      {list('Topics', 'topic', 'Open a topic and press Follow.')}
      {list('Saved searches', 'search', 'Search for something and press Follow.')}
      {list('Sources', 'source', 'Follow a source from the menu of one of its stories.')}
      <Card>
        <Head label='Saved stories' />
        {saved.length ? (
          <div className='divide-y divide-[#e3e3e3]'>
            {saved.map((story) => (
              <Row key={story.url} story={{ ...story, id: story.url }} read={read} go={go} />
            ))}
          </div>
        ) : (
          <p className='py-3 text-sm text-[#5f6368]'>Save a story from its menu to read it later.</p>
        )}
      </Card>
    </div>
  );
}

function SearchField({
  value,
  go,
  className
}: {
  value: string;
  go: PageProps['go'];
  className?: string;
}): React.JSX.Element {
  return (
    <form
      key={value}
      role='search'
      className={cn('flex h-12 items-center gap-3 rounded-[28px] bg-[#f0f4f9] pr-2 pl-4', className)}
      onSubmit={(event) => {
        event.preventDefault();
        const text = String(new FormData(event.currentTarget).get('q')).trim();
        if (text) go(`/search?q=${encodeURIComponent(text)}`);
      }}
    >
      <button aria-label='Search' className='grid size-8 place-items-center text-[#444746]'>
        <Icon name='search' size={22} />
      </button>
      <input
        name='q'
        defaultValue={value}
        placeholder='Search for topics, locations & sources'
        aria-label='Search for topics, locations and sources'
        className='min-w-0 flex-1 bg-transparent text-base text-[#1f1f1f] outline-none placeholder:text-[#5f6368]'
      />
    </form>
  );
}

/** Google News, as an app and at news.google.com. */
export default function NewsApp({ path, surface, navigate }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const wide = useSize(root).width >= 768;
  const player = usePlayer();
  const [searching, setSearching] = useState(false);
  const country = player?.home.countryCode ?? 'US';
  const { pathname, searchParams } = new URL(path, 'https://news.google.com');
  const page = pathname.replace(/\/$/, '') || '/';
  const query = searchParams.get('q') ?? '';
  const go = (to: string): void => {
    setSearching(false);
    navigate(to);
  };
  // As an app it opens stories in Chrome; inside Chrome the tab goes there.
  const read = (url: string): void => (surface === 'web' ? navigate(url) : openUrl(url));
  const props: PageProps = { go, read, country, wide };
  const topic = /^\/topics\/([A-Z]+)/.exec(page)?.[1];
  const nation = country === 'US' ? 'U.S.' : (player?.home.country ?? 'Nation');
  const topics = TOPICS.map(([id, label]) => [id, id === 'NATION' ? nation : label] as const);
  const topicName = topics.find(([id]) => id === topic)?.[1] ?? 'Top stories';
  const city = player?.home.city || player?.home.region || '';

  const content = (): React.JSX.Element => {
    if (topic === 'LOCAL')
      return (
        <Feed
          {...props}
          label={city || 'Local'}
          deps={[city]}
          load={() => mirror.news({ query: city, countryCode: country, limit: 40 })}
          follow={{ kind: 'search', key: city, label: city }}
        />
      );
    if (topic)
      return (
        <Feed
          {...props}
          label={topicName}
          deps={[topic, country]}
          load={() =>
            mirror.news({ topic: topic === 'TOP' ? undefined : topic, countryCode: country, limit: 60 })
          }
          follow={topic === 'TOP' ? undefined : { kind: 'topic', key: topic, label: topicName }}
        />
      );
    if (page === '/search' && query)
      return (
        <Feed
          {...props}
          label={query}
          deps={[query]}
          load={() => mirror.news({ query, countryCode: country, limit: 60 })}
          follow={{ kind: 'search', key: query, label: query }}
        />
      );
    if (page === '/stories' && query)
      return (
        <div data-page-title='Full coverage - Google News'>
          <p className='mx-auto flex max-w-[720px] items-center gap-2 px-4 pt-5 text-sm font-medium text-[#1867dc] @3xl:px-0'>
            <Icon name='full_coverage' size={20} /> Full coverage
          </p>
          <Feed
            {...props}
            label={searchParams.get('title') ?? query}
            deps={[query]}
            load={() => mirror.news({ query, countryCode: country, limit: 40 })}
          />
        </div>
      );
    if (page.startsWith('/sources/')) {
      const key = decodeURIComponent(page.slice(9));
      const label = searchParams.get('name') ?? key;
      return (
        <Feed
          {...props}
          label={label}
          deps={[key]}
          load={() => mirror.news({ query: `site:${key}`, countryCode: country, limit: 40 })}
          follow={{ kind: 'source', key, label }}
        />
      );
    }
    if (page === '/foryou') return <ForYou {...props} />;
    if (page === '/this-world')
      return (
        <div className='mx-auto w-full max-w-[720px] @3xl:py-8'>
          <FromThisWorld {...props} all />
        </div>
      );
    if (page === '/following') return <Following {...props} />;
    return <Home {...props} />;
  };

  const tabs: [string, string][] = [
    ['/', 'Home'],
    ['/foryou', 'For you'],
    ['/following', 'Following'],
    ['/this-world', 'This world'],
    ...topics.map(([id, label]): [string, string] => [`/topics/${id}`, label])
  ];
  const logo = (
    <button className='flex items-center gap-1.5' onClick={() => go('/')} aria-label='Google News'>
      <GoogleLogo width={wide ? 84 : 76} />
      <span className='font-google text-[22px] leading-none text-[#5f6368]'>News</span>
    </button>
  );

  return (
    <div
      ref={root}
      data-page-title={
        topic ? `${topicName} - Google News` : query ? `${query} - Google News` : 'Google News'
      }
      className='@container flex h-full flex-col bg-white font-google text-[#1f1f1f] @3xl:bg-[#f6f8fc]'
      style={{ colorScheme: 'light' }}
    >
      {wide ? (
        <header className='shrink-0 bg-white'>
          <div className='flex h-16 items-center gap-6 px-5'>
            <span className='flex-1'>{logo}</span>
            <SearchField value={page === '/search' ? query : ''} go={go} className='w-[min(672px,52%)]' />
            <span className='flex flex-1 items-center justify-end gap-1'>
              <AppsMenu onOpen={read} />
              <SignIn onOpen={read} />
            </span>
          </div>
          <nav
            aria-label='Topics'
            className='flex h-[49px] justify-start gap-7 overflow-x-auto border-b border-[#dadce0] px-6 text-sm font-medium text-[#5f6368] [scrollbar-width:none] @5xl:justify-center'
          >
            {tabs.map(([to, label], i) => (
              <span key={to} className={cn('flex shrink-0', i === 4 && 'border-l border-[#dadce0] pl-7')}>
                <button
                  aria-current={page === to ? 'page' : undefined}
                  onClick={() => go(to)}
                  className='relative whitespace-nowrap aria-[current=page]:text-[#1a73e8] aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-0 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-1 aria-[current=page]:after:rounded-t aria-[current=page]:after:bg-[#1a73e8]'
                >
                  {label}
                </button>
              </span>
            ))}
          </nav>
        </header>
      ) : (
        <header className='shrink-0 border-b border-[#e3e3e3]'>
          {searching ? (
            <div className='flex h-14 items-center gap-1 pr-3'>
              <button
                aria-label='Close search'
                className='grid size-12 place-items-center'
                onClick={() => setSearching(false)}
              >
                <Icon name='arrow_back' />
              </button>
              <SearchField value={query} go={go} className='h-11! flex-1' />
            </div>
          ) : (
            <div className='flex h-14 items-center gap-1 pr-2 pl-4'>
              <span className='flex-1'>{logo}</span>
              <button
                aria-label='Search news'
                className='grid size-11 place-items-center text-[#444746]'
                onClick={() => setSearching(true)}
              >
                <Icon name='search' />
              </button>
              <AppsMenu onOpen={read} />
              <SignIn onOpen={read} size={30} />
            </div>
          )}
          <nav
            aria-label='Topics'
            className='flex h-12 items-center gap-1 overflow-x-auto px-3 text-sm font-medium text-[#444746] [scrollbar-width:none]'
          >
            {tabs
              .filter(([to]) => to !== '/following' && to !== '/')
              .map(([to, label]) => (
                <button
                  key={to}
                  aria-current={page === to ? 'page' : undefined}
                  onClick={() => go(to)}
                  className='h-8 shrink-0 rounded-lg px-3 whitespace-nowrap aria-[current=page]:bg-[#c2e7ff] aria-[current=page]:text-[#004a77]'
                >
                  {label}
                </button>
              ))}
          </nav>
        </header>
      )}
      <main key={path} className='min-h-0 flex-1 overflow-y-auto'>
        {content()}
      </main>
      {!wide && (
        <nav aria-label='Main' className='flex h-16 shrink-0 bg-[#f0f4f9]'>
          {(
            [
              ['/', 'Home', page !== '/following', 'home'],
              ['/following', 'Following', page === '/following', 'star']
            ] as const
          ).map(([to, label, on, icon]) => (
            <button
              key={to}
              aria-current={on ? 'page' : undefined}
              onClick={() => go(to)}
              className='flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium'
            >
              <span
                className={cn(
                  'grid h-8 w-16 place-items-center rounded-full',
                  on && 'bg-[#c2e7ff] text-[#004a77]'
                )}
              >
                <Icon name={on ? `${icon}_fill` : icon} size={24} />
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
