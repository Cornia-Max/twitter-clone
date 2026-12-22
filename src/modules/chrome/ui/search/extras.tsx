import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { mirror, useMirror } from '@/mirror';
import { timeAgo } from '@/ui/format';
import { searchUrl } from '../../engine/address';
import { articleStory, asStory } from '../browser/discover';
import { Favicon } from '../browser/favicon';
import { sourceIcon, StoryPicture } from '../browser/story-card';
import { Icon } from '../icon';
import { press } from '../../press/state';
import { parseQuery, relevance } from '../../search/rank';
import { companyPanel } from '../../search/corpus';
import { INK, LINE, LINK, SOFT } from './result-item';
import type { ReactNode } from 'react';
import type { Result } from '../../search/rank';
import type { Story } from '../browser/story-card';

export interface PartProps {
  query: string;
  onOpen: (url: string) => void;
}

export const BLOCK =
  'mb-1.5 bg-white px-4 py-4 @3xl:mb-8 @3xl:bg-transparent @3xl:p-0 dark:bg-[#1f1f1f] @3xl:dark:bg-transparent';
export const Title = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h2 className={cn('mb-3 font-google text-[22px] leading-7', INK)}>{children}</h2>
);

/** In-world stories that fit a search, as cards. */
export function useWorldStories(query: string): Story[] {
  const { articles } = press.use((s) => ({ articles: s.articles }));
  const wanted = parseQuery(query);
  return articles
    .filter(
      (a) =>
        relevance(wanted, {
          url: a.url,
          title: a.title,
          text: `${a.dek} ${a.body}`,
          snippet: a.dek,
          site: a.outlet
        }) > 0.3
    )
    .slice(0, 6)
    .map(articleStory);
}

/** Fresh stories about a search, when there are enough of them to mean that something is going on. */
export function TopStories({
  query,
  onOpen,
  onMore
}: PartProps & { onMore: () => void }): React.JSX.Element | null {
  const { data } = useMirror(() => mirror.news({ query, limit: 8 }), [query]);
  const world = useWorldStories(query);
  const now = useNow(60_000);
  const wanted = parseQuery(query);
  const fresh = (data ?? []).filter(({ publishedAt }) => now - publishedAt < 8 * 86_400_000);
  // Every word was in the news somewhere this week. Several headlines about it make it news.
  const about = fresh.filter(
    ({ title, url, source }) => relevance(wanted, { title, url, text: '', snippet: '', site: source }) > 0.8
  );
  if (about.length + world.length < 3) return null;
  const stories = [...world.slice(0, Math.max(1, 6 - about.length)), ...about.map(asStory)].slice(0, 6);
  const own = new Set(world.map(({ id }) => id));
  return (
    <section aria-label='Top stories' className={BLOCK}>
      <Title>Top stories</Title>
      <ul className='-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 @3xl:mx-0 @3xl:grid @3xl:grid-cols-3 @3xl:gap-4 @3xl:overflow-visible @3xl:px-0'>
        {stories.map((story) => (
          <li key={story.id} className='w-60 shrink-0 snap-start @3xl:w-auto'>
            <button
              onClick={() => onOpen(story.url)}
              className={cn('flex h-full w-full flex-col overflow-hidden rounded-2xl border text-left', LINE)}
            >
              <StoryPicture url={story.imageUrl} className='h-32 w-full' />
              <span className={cn('flex flex-1 flex-col gap-2 p-3', INK)}>
                <span className={cn('flex items-center gap-1.5 text-xs', SOFT)}>
                  <img src={sourceIcon(story)} alt='' className='size-4 rounded-sm' />
                  <span className='truncate'>{story.source}</span>
                  {own.has(story.id) && (
                    <span className='shrink-0 rounded-full bg-[#e8f0fe] px-1.5 text-[10px] leading-4 text-[#174ea6] dark:bg-[#28354a] dark:text-[#a8c7fa]'>
                      This world
                    </span>
                  )}
                </span>
                <span className='line-clamp-4 text-[15px] leading-5'>{story.title}</span>
                <span className={cn('mt-auto text-xs', SOFT)}>{timeAgo(story.at, { style: 'long' })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <More label='More news' onClick={onMore} />
    </section>
  );
}

export const More = ({ label, onClick }: { label: string; onClick: () => void }): React.JSX.Element => (
  <button
    onClick={onClick}
    className='mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#f1f3f4] font-google text-sm text-[#1f1f1f] hover:bg-[#e8eaed] dark:bg-[#303134] dark:text-[#e8eaed] dark:hover:bg-[#3c4043]'
  >
    {label} <Icon name='arrow_forward' size={18} />
  </button>
);

/** One question, answered from the search results for it once it is opened. */
function Question({
  question,
  onOpen
}: {
  question: string;
  onOpen: (url: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { data, loading } = useMirror(() => (open ? mirror.webSearch(question) : null), [open, question]);
  const best = data?.[0];
  return (
    <li className={cn('border-t last:border-b', LINE)}>
      <button
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn('flex min-h-13 w-full items-center gap-4 py-2 text-left text-base', INK)}
      >
        <span className='flex-1'>{question[0].toUpperCase() + question.slice(1)}?</span>
        <Icon name={open ? 'keyboard_arrow_up' : 'keyboard_arrow_down'} size={24} className={SOFT} />
      </button>
      {open && (
        <div className='pb-4 text-[15px] leading-6'>
          {best ? (
            <>
              <p className={INK}>{best.snippet}</p>
              <button
                onClick={() => onOpen(best.url)}
                className={cn('mt-2 block text-left text-lg leading-6 hover:underline', LINK)}
              >
                {best.title}
              </button>
              <p className={cn('mt-1 flex items-center gap-2 text-xs', SOFT)}>
                <Favicon url={best.url} size={16} /> {best.site}
              </p>
              <button onClick={() => onOpen(searchUrl(question))} className={cn('mt-3 text-sm', LINK)}>
                Search for: {question}
              </button>
            </>
          ) : (
            <p className={SOFT}>{loading ? 'Looking for an answer...' : 'No answer found.'}</p>
          )}
        </div>
      )}
    </li>
  );
}

export function PeopleAlsoAsk({ query, onOpen }: PartProps): React.JSX.Element | null {
  const { data } = useMirror(
    () =>
      Promise.all(
        ['what', 'why', 'how', 'is'].map((word) =>
          mirror.suggest(`${word} ${query}`).catch(() => [] as string[])
        )
      ),
    [query]
  );
  const seen = new Set([query.toLowerCase()]);
  const questions: string[] = [];
  for (let row = 0; row < 3 && questions.length < 4; row++)
    for (const list of data ?? []) {
      const one = list[row]?.replace(/\?+$/, '');
      if (
        !one ||
        seen.has(one) ||
        // The words put together, which nobody ever asked like that.
        one.endsWith(` ${query.toLowerCase()}`) ||
        !/^(what|why|how|is|who|when|where|can|does|are) /.test(one) ||
        one.split(' ').length < 4
      )
        continue;
      seen.add(one);
      questions.push(one);
    }
  if (questions.length < 2) return null;
  return (
    <section aria-label='People also ask' className={BLOCK}>
      <Title>People also ask</Title>
      <ul>
        {questions.slice(0, 4).map((question) => (
          <Question key={question} question={question} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}

export function Related({ query, onOpen }: PartProps): React.JSX.Element | null {
  const { data } = useMirror(() => mirror.suggest(`${query} `), [query]);
  const low = query.toLowerCase();
  const all = (data ?? []).filter((one) => one.toLowerCase() !== low);
  const longer = all.filter((one) => one.toLowerCase().startsWith(low));
  const list = (longer.length > 3 ? longer : all).slice(0, 8);
  if (!list.length) return null;
  return (
    <section aria-label='People also search for' className={BLOCK}>
      <Title>People also search for</Title>
      <ul className='grid gap-2 @lg:grid-cols-2'>
        {list.map((one) => (
          <li key={one}>
            <button
              onClick={() => onOpen(searchUrl(one))}
              className={cn(
                'flex min-h-12 w-full items-center gap-3 rounded-full bg-[#f1f3f4] px-4 py-2 text-left font-google text-base hover:bg-[#e8eaed] dark:bg-[#303134] dark:hover:bg-[#3c4043]',
                INK
              )}
            >
              <Icon name='search' size={20} className={SOFT} />
              <span>
                {one.startsWith(low) ? (
                  <>
                    {one.slice(0, low.length)}
                    <b className='font-semibold'>{one.slice(low.length)}</b>
                  </>
                ) : (
                  one
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ImageStrip({
  query,
  onOpen,
  onMore
}: PartProps & { onMore: () => void }): React.JSX.Element | null {
  const { data } = useMirror(() => mirror.images(query, 8), [query]);
  if (!data || data.length < 4) return null;
  return (
    <section aria-label='Images' className={BLOCK}>
      <Title>Images</Title>
      <ul className='flex h-40 gap-2 overflow-x-auto rounded-2xl'>
        {data.map((image) => (
          <li key={image.url} className='h-full shrink-0'>
            <button aria-label={image.title} onClick={() => onOpen(image.sourceUrl)} className='h-full'>
              <StoryPicture url={image.thumbUrl} className='h-full max-w-72' />
            </button>
          </li>
        ))}
      </ul>
      <More label='More images' onClick={onMore} />
    </section>
  );
}

const PANEL =
  'mb-1.5 border-y bg-white p-4 font-google @3xl:mb-6 @3xl:rounded-2xl @3xl:border @3xl:p-5 dark:bg-[#1f1f1f]';

/** The box about a thing: Wikipedia's text, or the player's company once this world really knows it. */
export function KnowledgePanel({
  query,
  results,
  onOpen
}: PartProps & { results: Result[] }): React.JSX.Element | null {
  const wiki = results.find(({ url }) => /^https:\/\/en\.wikipedia\.org\/wiki\/[^:]+$/.test(url));
  const title = wiki ? decodeURIComponent(wiki.url.split('/wiki/')[1]).replace(/_/g, ' ') : '';
  // Only when the article is about the search, not merely found by it.
  const bare = title.toLowerCase().replace(/ \(.*\)$/, '');
  const fits = !!title && (query.toLowerCase().includes(bare) || bare.includes(query.toLowerCase().trim()));
  const { data, loading } = useMirror(() => (fits ? mirror.wikiSummary(title) : null), [fits, title]);
  // Wikipedia answers slowly when many ask: then the first paragraph comes from the article itself.
  const late = fits && !loading && !data;
  const { data: article } = useMirror(
    () => (late && wiki ? mirror.article(wiki.url) : null),
    [late, wiki?.url]
  );
  const extract = data?.extract ?? article?.text.split('\n').find((line) => line.length > 90);
  const company = companyPanel(query);
  if (company)
    return (
      <section aria-label='About' className={cn(PANEL, LINE, INK)}>
        <div className='flex items-start gap-4'>
          <div className='flex-1'>
            <h2 className='text-[26px] leading-8'>{company.name}</h2>
            <p className={cn('text-sm', SOFT)}>Company</p>
          </div>
          <StoryPicture
            url={company.logoUrl}
            className='h-16 max-w-32 min-w-16 rounded-xl border border-black/5 bg-white! object-contain! p-1.5'
          />
        </div>
        {company.domain && (
          <button
            className='mt-3 flex h-9 items-center gap-2 rounded-full bg-[#e8f0fe] px-4 text-sm text-[#174ea6] dark:bg-[#28354a] dark:text-[#a8c7fa]'
            onClick={() => onOpen(`https://${company.domain}/`)}
          >
            <Icon name='public' size={18} /> Website
          </button>
        )}
        {company.description && <p className='mt-4 text-[15px] leading-6'>{company.description}</p>}
        <dl className='mt-3 space-y-2 text-[15px]'>
          {(
            [
              ['Legal name', company.legalName],
              [
                'Founded',
                company.founded &&
                  new Date(company.founded).toLocaleDateString('en-US', {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric'
                  })
              ],
              ['Incorporated in', company.place],
              ['Founders', company.founders.join(', ')]
            ] as const
          ).map(([name, value]) =>
            value ? (
              <div key={name}>
                <dt className='inline font-medium'>{name}: </dt>
                <dd className='inline'>{value}</dd>
              </div>
            ) : null
          )}
        </dl>
        <p className={cn('mt-4 text-xs', SOFT)}>Known in this world from {company.articles} articles.</p>
      </section>
    );
  if (!wiki || !fits || !extract) return null;
  return (
    <section aria-label={`About ${title}`} className={cn(PANEL, LINE, INK)}>
      <h2 className='text-[26px] leading-8'>{data?.title ?? title}</h2>
      {data?.description && (
        <p className={cn('mt-0.5 text-sm', SOFT)}>
          {data.description[0].toUpperCase() + data.description.slice(1)}
        </p>
      )}
      <StoryPicture
        url={data?.imageUrl ?? article?.heroImage}
        className='mt-4 max-h-60 w-full rounded-xl object-contain!'
      />
      <p className='mt-4 text-[15px] leading-6'>
        {extract}{' '}
        <button className={cn(LINK, 'hover:underline')} onClick={() => onOpen(wiki.url)}>
          Wikipedia
        </button>
      </p>
    </section>
  );
}
