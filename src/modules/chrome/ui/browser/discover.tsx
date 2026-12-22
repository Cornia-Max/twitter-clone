import { useMemo, useState } from 'react';
import cn from 'clsx';
import { mirror, useMirror } from '@/mirror';
import { usePlayer } from '@/world/player';
import { Dialog } from '@/ui/dialog';
import { library } from '../../engine/browser';
import { press } from '../../press/state';
import { Icon } from '../icon';
import { StoryCard } from './story-card';
import { outletOnHost } from '../../press/outlets';
import type { NewsItem } from '@/contracts/mirror';
import type { SimArticle } from '@/contracts/press';
import type { Story } from './story-card';

export const asStory = (item: NewsItem): Story => ({
  id: item.url,
  title: item.title,
  url: item.url,
  source: item.source,
  domain: item.sourceDomain,
  at: item.publishedAt,
  imageUrl: item.imageUrl,
  snippet: item.snippet
});
export const articleStory = (a: SimArticle): Story => ({
  id: a.url,
  title: a.title,
  url: a.url,
  source: outletOnHost(a.outletDomain) ? a.outlet : `${a.outlet}, simulated`,
  domain: a.outletDomain,
  at: a.publishedAt,
  imageUrl: a.heroUrl,
  snippet: a.dek
});

/** One from each list in turn, nothing twice. */
export function interleave(lists: Story[][]): Story[] {
  const seen = new Set<string>();
  const out: Story[] = [];
  for (let row = 0; lists.some((list) => row < list.length); row++)
    for (const list of lists) {
      const story = list[row];
      if (!story || seen.has(story.title)) continue;
      seen.add(story.title);
      out.push(story);
    }
  return out;
}

function useFeed(): { stories: Story[]; loading: boolean; failed: boolean; reload: () => void } {
  const country = usePlayer()?.home.countryCode ?? 'US';
  const top = useMirror(() => mirror.news({ countryCode: country, limit: 24 }), [country]);
  const tech = useMirror(
    () => mirror.news({ topic: 'TECHNOLOGY', countryCode: country, limit: 16 }),
    [country]
  );
  const { hidden, sources } = library.use((s) => ({ hidden: s.hiddenStories, sources: s.hiddenSources }));
  const stories = useMemo(
    () =>
      interleave([(top.data ?? []).map(asStory), (tech.data ?? []).map(asStory)]).filter(
        ({ id, source }) => !hidden.includes(id) && !sources.includes(source)
      ),
    [top.data, tech.data, hidden, sources]
  );
  return {
    stories,
    loading: top.loading && tech.loading,
    failed: top.failed && tech.failed,
    reload: () => {
      top.reload();
      tech.reload();
    }
  };
}

function FeedSettings({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const { shown, sources } = library.use((s) => ({ shown: s.showDiscover, sources: s.hiddenSources }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Discover settings'
      className='w-full max-w-sm rounded-[28px] bg-white p-6 font-google text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]'
    >
      <h2 className='text-xl'>Discover</h2>
      <button
        role='switch'
        aria-checked={shown}
        onClick={() => library.set((s) => void (s.showDiscover = !shown))}
        className='mt-4 flex w-full items-center justify-between text-left text-[15px]'
      >
        Show articles on the new tab page
        <span
          className={cn(
            'flex h-7 w-12 items-center rounded-full px-1 transition-colors',
            shown ? 'bg-[#0b57d0] dark:bg-[#a8c7fa]' : 'bg-[#c4c7c5] dark:bg-[#5f6368]'
          )}
        >
          <span
            className={cn(
              'size-5 rounded-full bg-white transition-transform dark:bg-[#131314]',
              shown && 'translate-x-5'
            )}
          />
        </span>
      </button>
      {sources.length > 0 && (
        <>
          <h3 className='mt-6 text-sm text-[#5f6368] dark:text-[#9aa0a6]'>Sources you do not see</h3>
          <ul>
            {sources.map((source) => (
              <li key={source} className='flex items-center justify-between py-1.5 text-[15px]'>
                {source}
                <button
                  className='rounded-full px-3 py-1.5 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
                  onClick={() =>
                    library.set(
                      (s) => void (s.hiddenSources = s.hiddenSources.filter((one) => one !== source))
                    )
                  }
                >
                  Show again
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className='mt-6 flex justify-end'>
        <button
          className='rounded-full px-4 py-2 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </Dialog>
  );
}

/** Real news under the search box of the new tab page; what newsrooms of this world wrote stands apart. */
export function Discover({
  onOpen,
  columns
}: {
  onOpen: (url: string) => void;
  columns?: boolean;
}): React.JSX.Element | null {
  const feed = useFeed();
  const { articles } = press.use((s) => ({ articles: s.articles }));
  const { shown, hidden } = library.use((s) => ({ shown: s.showDiscover, hidden: s.hiddenStories }));
  const [settings, setSettings] = useState(false);
  const [many, setMany] = useState(14);
  const here = articles.filter(({ url }) => !hidden.includes(url)).slice(0, 3);
  const grid = cn('grid gap-3', columns && '@3xl:grid-cols-2 @6xl:grid-cols-3');
  return (
    <section aria-label='Discover' className='pb-6'>
      {here.length > 0 && shown && (
        <>
          <h2 className='px-1 pt-1 pb-2 text-sm font-medium text-[#444746] dark:text-[#c4c7c5]'>
            From this world
          </h2>
          <div className={cn(grid, 'mb-5')}>
            {here.map((article) => (
              <StoryCard key={article.id} story={articleStory(article)} onOpen={() => onOpen(article.url)} />
            ))}
          </div>
        </>
      )}
      <div className='flex items-center justify-between py-1 pl-1'>
        <h2 className='text-sm font-medium text-[#444746] dark:text-[#c4c7c5]'>Discover</h2>
        <button
          aria-label='Discover settings'
          onClick={() => setSettings(true)}
          className='grid size-10 place-items-center rounded-full text-[#444746] dark:text-[#c4c7c5]'
        >
          <Icon name='settings' size={20} />
        </button>
      </div>
      {!shown ? (
        <button
          className='h-10 rounded-full border border-[#747775] px-5 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
          onClick={() => library.set((s) => void (s.showDiscover = true))}
        >
          Show articles
        </button>
      ) : feed.stories.length ? (
        <>
          <div className={grid}>
            {feed.stories.slice(0, many).map((story, i) => (
              <StoryCard
                key={story.id}
                story={story}
                big={!columns && i % 5 === 0 && !!story.imageUrl}
                onOpen={() => onOpen(story.url)}
              />
            ))}
          </div>
          {many < feed.stories.length && (
            <button
              className='mx-auto mt-4 block h-10 rounded-full bg-[#e8eef9] px-6 text-sm font-medium text-[#0b57d0] dark:bg-[#35363a] dark:text-[#a8c7fa]'
              onClick={() => setMany(many + 14)}
            >
              More
            </button>
          )}
        </>
      ) : feed.loading ? (
        <div className={grid} aria-busy='true'>
          {[0, 1, 2].map((n) => (
            <div key={n} className='h-36 animate-pulse rounded-2xl bg-[#f0f3f8] dark:bg-[#282a2d]' />
          ))}
        </div>
      ) : (
        <div className='rounded-2xl bg-[#f6f8fc] p-6 text-center text-[15px] text-[#5f6368] dark:bg-[#282a2d] dark:text-[#9aa0a6]'>
          <p>
            {feed.failed
              ? 'Can’t load stories right now.'
              : 'No stories left. New ones arrive during the day.'}
          </p>
          <button
            className='mt-3 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
            onClick={feed.reload}
          >
            Try again
          </button>
        </div>
      )}
      <FeedSettings open={settings} onClose={() => setSettings(false)} />
    </section>
  );
}
