import { useState } from 'react';
import cn from 'clsx';
import { mirror, useMirror } from '@/mirror';
import { timeAgo } from '@/ui/format';
import { MapView } from '@/ui/map';
import { Spinner } from '@/ui/spinner';
import { save } from '../browser/actions';
import { asStory } from '../browser/discover';
import { Favicon } from '../browser/favicon';
import { sourceIcon, StoryPicture } from '../browser/story-card';
import { Icon } from '../icon';
import { parseQuery } from '../../search/rank';
import { player } from '@/world/player';
import { useWorldStories } from './extras';
import { INK, LINE, LINK, ResultItem, SOFT } from './result-item';
import type { PartProps } from './extras';
import type { Story } from '../browser/story-card';
import type { NewsItem } from '@/contracts/mirror';

export function Nothing({
  query,
  failed,
  onRetry
}: {
  query: string;
  failed: boolean;
  onRetry: () => void;
}): React.JSX.Element {
  return failed ? (
    <div className={cn('px-4 py-10 @3xl:px-0', INK)}>
      <p className='text-lg'>Google cannot be reached right now</p>
      <p className={cn('mt-2 text-[15px]', SOFT)}>The search needs the real web, and it did not answer.</p>
      <button
        onClick={onRetry}
        className='mt-4 h-10 rounded-full bg-[#0b57d0] px-5 text-sm font-medium text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'
      >
        Try again
      </button>
    </div>
  ) : (
    <div className={cn('px-4 py-8 text-[15px] leading-6 @3xl:px-0', INK)}>
      <p>
        Your search - <b>{query}</b> - did not match any documents.
      </p>
      <p className='mt-4'>Suggestions:</p>
      <ul className='mt-1 list-disc pl-8'>
        <li>Make sure that all words are spelled correctly.</li>
        <li>Try different keywords.</li>
        <li>Try more general keywords.</li>
      </ul>
    </div>
  );
}

export const Loading = (): React.JSX.Element => (
  <div className='grid h-60 place-items-center'>
    <Spinner size={32} />
  </div>
);

function NewsRow({
  story,
  onOpen,
  mark
}: {
  story: Story;
  onOpen: (url: string) => void;
  mark?: boolean;
}): React.JSX.Element {
  return (
    <li
      className={cn(
        'border-b bg-white px-4 py-4 @3xl:bg-transparent @3xl:px-0 dark:bg-[#1f1f1f] @3xl:dark:bg-transparent',
        LINE
      )}
    >
      <button className='flex w-full gap-4 text-left' onClick={() => onOpen(story.url)}>
        <span className='min-w-0 flex-1'>
          <span className={cn('flex items-center gap-2 text-xs', SOFT)}>
            <img src={sourceIcon(story)} alt='' className='size-4 rounded-sm' />
            {story.source}
            {mark && (
              <span className='rounded-full bg-[#e8f0fe] px-2 leading-5 text-[#174ea6] dark:bg-[#28354a] dark:text-[#a8c7fa]'>
                From this world
              </span>
            )}
          </span>
          <span className={cn('mt-1.5 block text-lg leading-6', LINK)}>{story.title}</span>
          {story.snippet && (
            <span className={cn('mt-1 line-clamp-2 text-sm leading-[22px]', SOFT)}>{story.snippet}</span>
          )}
          <span className={cn('mt-1.5 block text-xs', SOFT)}>{timeAgo(story.at, { style: 'long' })}</span>
        </span>
        <StoryPicture url={story.imageUrl} className='size-[92px] shrink-0 rounded-xl' />
      </button>
    </li>
  );
}

export function NewsTab({ query, onOpen }: PartProps): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(() => mirror.news({ query, limit: 40 }), [query]);
  const world = useWorldStories(query);
  if (loading && !data) return <Loading />;
  if (!data?.length && !world.length) return <Nothing query={query} failed={failed} onRetry={reload} />;
  return (
    <ul>
      {world.map((story) => (
        <NewsRow key={story.id} story={story} onOpen={onOpen} mark />
      ))}
      {data?.map((item) => (
        <NewsRow key={item.url} story={asStory(item)} onOpen={onOpen} />
      ))}
    </ul>
  );
}

type Image = Awaited<ReturnType<typeof mirror.images>>[number];

const fromNews = ({ imageUrl, title, source, url }: NewsItem): Image[] =>
  imageUrl
    ? [{ url: imageUrl, thumbUrl: imageUrl, title, credit: source, sourceUrl: url, width: 0, height: 0 }]
    : [];

export function ImagesTab({ query, onOpen }: PartProps): React.JSX.Element {
  const { data: found, loading, failed, reload } = useMirror(() => mirror.images(query, 48), [query]);
  // The picture index lets few people in at a time. The pictures of the news about it are always there.
  const { data: news, loading: waiting } = useMirror(
    () => (failed && !found?.length ? mirror.news({ query, limit: 40 }) : null),
    [query, failed, !found?.length]
  );
  const data = found?.length ? found : news?.flatMap(fromNews);
  const [chosen, setChosen] = useState<Image | null>(null);
  if ((loading || waiting) && !data) return <Loading />;
  if (!data?.length) return <Nothing query={query} failed={failed} onRetry={reload} />;
  return (
    <div className='flex gap-6 bg-white px-3 py-3 @3xl:px-6 dark:bg-[#1f1f1f]'>
      <ul className='flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-5 after:grow-[999]'>
        {data.map((image) => {
          const ratio = Math.min(2.4, Math.max(0.6, image.width / image.height || 1.4));
          return (
            <li key={image.url} style={{ flexGrow: ratio, flexBasis: ratio * 150 }}>
              <button
                onClick={() => setChosen(image)}
                aria-pressed={chosen === image}
                className='block w-full text-left'
              >
                <span
                  className={cn(
                    'block h-40 overflow-hidden rounded-2xl @3xl:h-48',
                    chosen === image && 'ring-3 ring-[#4c8df6]'
                  )}
                >
                  <StoryPicture url={image.thumbUrl} className='size-full' />
                </span>
                <span className={cn('mt-2 line-clamp-1 text-[13px]', INK)}>{image.title}</span>
                <span className={cn('line-clamp-1 text-xs', SOFT)}>{image.credit}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {chosen && (
        <aside className='absolute inset-x-0 bottom-0 z-10 max-h-[85%] overflow-y-auto rounded-t-3xl bg-[#202124] p-4 text-[#e8eaed] shadow-2xl @3xl:sticky @3xl:top-4 @3xl:z-0 @3xl:h-fit @3xl:w-[420px] @3xl:shrink-0 @3xl:rounded-3xl'>
          <div className='flex items-center gap-2'>
            <span className='flex-1 truncate text-sm'>{chosen.credit}</span>
            <button
              aria-label='Download picture'
              className='grid size-10 place-items-center'
              onClick={() => void save(chosen.url, chosen.title)}
            >
              <Icon name='download' size={22} />
            </button>
            <button
              aria-label='Close'
              className='grid size-10 place-items-center'
              onClick={() => setChosen(null)}
            >
              <Icon name='close' size={22} />
            </button>
          </div>
          <StoryPicture url={chosen.url} className='mt-2 max-h-[420px] w-full rounded-xl object-contain!' />
          <p className='mt-3 text-lg leading-6'>{chosen.title}</p>
          <p className='mt-1 text-xs text-[#9aa0a6]'>
            {chosen.width > 0 && `${chosen.width} × ${chosen.height}. `}Pictures can be subject to copyright.
          </p>
          <button
            className='mt-4 h-10 rounded-full bg-[#a8c7fa] px-5 text-sm font-medium text-[#062e6f]'
            onClick={() => onOpen(chosen.sourceUrl)}
          >
            Visit
          </button>
        </aside>
      )}
    </div>
  );
}

const videoId = (url: string): string | undefined =>
  /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/.exec(url)?.[1];

export function VideosTab({ query, onOpen }: PartProps): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(
    () => mirror.webSearch(`youtube watch ${query} video`),
    [query]
  );
  const { data: others } = useMirror(() => mirror.webSearch(`${query} youtube`), [query]);
  const all = [...(data ?? []), ...(others ?? [])].filter(
    ({ url }) => videoId(url) || /vimeo\.com\/\d|ted\.com\/talks\/|twitch\.tv\/videos/.test(url)
  );
  const list = all.filter(({ url }, i) => all.findIndex((one) => one.url === url) === i);
  if (loading && !data) return <Loading />;
  if (!list.length) return <Nothing query={query} failed={failed} onRetry={reload} />;
  return (
    <ul>
      {list.map((video) => {
        const id = videoId(video.url);
        return (
          <li
            key={video.url}
            className={cn(
              'border-b bg-white px-4 py-4 @3xl:border-0 @3xl:bg-transparent @3xl:px-0 dark:bg-[#1f1f1f] @3xl:dark:bg-transparent',
              LINE
            )}
          >
            <button className='flex w-full gap-4 text-left' onClick={() => onOpen(video.url)}>
              <span className='relative grid h-[78px] w-[138px] shrink-0 place-items-center overflow-hidden rounded-xl bg-[#e8eaed] @3xl:h-[92px] @3xl:w-[164px] dark:bg-[#303134]'>
                {id ? (
                  <StoryPicture url={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} className='size-full' />
                ) : (
                  <Favicon url={video.url} size={32} />
                )}
                <svg viewBox='0 0 24 24' width='30' height='30' className='absolute' aria-hidden>
                  <circle cx='12' cy='12' r='12' fill='#000' opacity='.6' />
                  <path d='M9.5 7.5v9l7-4.5z' fill='#fff' />
                </svg>
              </span>
              <span className='min-w-0 flex-1'>
                <span
                  className={cn('line-clamp-2 text-base leading-[22px] @3xl:text-lg @3xl:leading-6', LINK)}
                >
                  {video.title}
                </span>
                <span className={cn('mt-1 flex items-center gap-1.5 text-xs', SOFT)}>
                  <Favicon url={video.url} size={14} /> {video.site}
                </span>
                <span className={cn('mt-1 line-clamp-2 text-[13px] leading-5', SOFT)}>{video.snippet}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Real shops as the web search finds them, and the one shop where this world's money buys something. */
export function ShoppingTab({ query, onOpen }: PartProps): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(() => mirror.webSearch(`buy ${query} price`), [query]);
  return (
    <>
      <button
        onClick={() => onOpen(`https://www.amazon.com/s?k=${encodeURIComponent(query)}`)}
        className={cn(
          'm-4 flex w-[calc(100%-2rem)] items-center gap-4 rounded-2xl border bg-white p-4 text-left @3xl:mx-0 @3xl:mb-7 @3xl:w-full dark:bg-[#1f1f1f]',
          LINE,
          INK
        )}
      >
        <Favicon url='https://www.amazon.com/' size={36} />
        <span className='flex-1'>
          <span className='block text-base font-medium'>See &ldquo;{query}&rdquo; on Amazon</span>
          <span className={cn('block text-[13px]', SOFT)}>
            In this world you can order there and it arrives
          </span>
        </span>
        <Icon name='arrow_forward' size={22} />
      </button>
      {loading && !data ? (
        <Loading />
      ) : data?.length ? (
        data.map((result) => (
          <ResultItem key={result.url} result={result} query={parseQuery(query)} onOpen={onOpen} />
        ))
      ) : (
        <Nothing query={query} failed={failed} onRetry={reload} />
      )}
    </>
  );
}

export function MapsTab({ query, onOpen }: PartProps): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(
    () => (query ? mirror.searchPlace(query) : null),
    [query]
  );
  const home = player.get().me?.home;
  const [at, setAt] = useState(0);
  const places = query ? (data ?? []) : home ? [home] : [];
  const place = places[at] ?? places[0];
  if (loading && query && !data) return <Loading />;
  if (!place) return <Nothing query={query} failed={failed} onRetry={reload} />;
  return (
    <div className='flex h-full min-h-[560px] flex-col @3xl:flex-row-reverse'>
      <MapView
        className='min-h-72 flex-1'
        center={{ lat: place.lat, lon: place.lon }}
        zoom={11}
        markers={places.map((one, i) => ({
          id: String(i),
          lat: one.lat,
          lon: one.lon,
          label: one.city || one.region
        }))}
        label={`Map of ${place.city || place.region}`}
      />
      <ul className='shrink-0 overflow-y-auto bg-white font-google @3xl:w-96 dark:bg-[#1f1f1f]'>
        {places.map((one, i) => (
          <li key={`${one.lat},${one.lon}`} className={cn('border-b', LINE)}>
            <button
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              className={cn(
                'block w-full px-5 py-4 text-left aria-pressed:bg-[#f1f3f4] dark:aria-pressed:bg-[#303134]',
                INK
              )}
            >
              <span className='block text-lg'>{one.city || one.region || one.country}</span>
              <span className={cn('block text-sm', SOFT)}>
                {[one.region, one.country].filter(Boolean).join(', ')}
              </span>
              <span className={cn('block text-sm', SOFT)}>
                {one.lat.toFixed(4)}, {one.lon.toFixed(4)}
              </span>
            </button>
            {i === at && (
              <button
                onClick={() =>
                  onOpen(
                    `https://www.google.com/search?q=${encodeURIComponent(`weather ${one.city || one.region}`)}`
                  )
                }
                className={cn('px-5 pb-4 text-sm', LINK)}
              >
                Weather there
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
