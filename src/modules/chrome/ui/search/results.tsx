import cn from 'clsx';
import { useEffect, useRef } from 'react';
import { player } from '@/world/player';
import { searchUrl } from '../../engine/address';
import { answerFor } from '../../search/answers';
import { localSearch } from '../../search/local';
import { parseQuery } from '../../search/rank';
import { GoogleLogo } from '../google-logo';
import { Icon } from '../icon';
import { AnswerCard } from './answer-card';
import { AppsMenu } from './apps-menu';
import { ImageStrip, KnowledgePanel, PeopleAlsoAsk, Related, TopStories } from './extras';
import { SearchField, SignIn } from './home';
import { OverviewBox, Sparkle } from './overview-box';
import { mapsUrl, Places } from './places';
import { LINE, ResultItem, SOFT } from './result-item';
import { useSearch } from './use-search';
import { ImagesTab, Loading, NewsTab, Nothing, ShoppingTab, VideosTab } from './verticals';

type Kind = 'ai' | 'all' | 'images' | 'videos' | 'news' | 'shopping';
/** Google's own parameters. */
const TABS: [kind: Kind, label: string, extra: string][] = [
  ['ai', 'AI Mode', '&udm=50'],
  ['all', 'All', ''],
  ['images', 'Images', '&udm=2'],
  ['videos', 'Videos', '&udm=7'],
  ['news', 'News', '&tbm=nws'],
  ['shopping', 'Shopping', '&udm=28']
];
const kindOf = (params: URLSearchParams): Kind =>
  TABS.find(([, , extra]) => extra && params.get(extra.slice(1, 4)) === extra.slice(5))?.[0] ??
  (params.get('tbm') === 'isch' ? 'images' : 'all');

interface TabProps {
  query: string;
  onOpen: (url: string) => void;
}

function Pages({
  query,
  page,
  more,
  onOpen
}: TabProps & { page: number; more: boolean }): React.JSX.Element | null {
  const go = (to: number): void => onOpen(searchUrl(query, to > 1 ? `&start=${(to - 1) * 10}` : ''));
  if (page === 1 && !more) return null;
  const last = more ? page + 1 : page;
  return (
    <nav
      aria-label='Pages'
      className='flex items-center justify-center gap-2 bg-white py-6 font-google text-sm @3xl:bg-transparent dark:bg-[#1f1f1f]'
    >
      {page > 1 && (
        <button className='h-10 px-3 text-[#1a0dab] dark:text-[#99c3ff]' onClick={() => go(page - 1)}>
          Previous
        </button>
      )}
      {Array.from({ length: last }, (_, i) => i + 1)
        .slice(-7)
        .map((n) => (
          <button
            key={n}
            aria-current={n === page ? 'page' : undefined}
            onClick={() => go(n)}
            className={cn(
              'size-10 rounded-full',
              n === page ? 'font-bold' : 'text-[#1a0dab] hover:underline dark:text-[#99c3ff]'
            )}
          >
            {n}
          </button>
        ))}
      {more && (
        <button className='h-10 px-3 text-[#1a0dab] dark:text-[#99c3ff]' onClick={() => go(page + 1)}>
          Next
        </button>
      )}
    </nav>
  );
}

function AllTab({ query, page, onOpen }: TabProps & { page: number }): React.JSX.Element {
  const answer = page === 1 ? answerFor(query) : null;
  const { home } = player.use((s) => ({ home: s.me?.home }));
  // A forecast is always for some place: where the player lives, unless they say otherwise.
  const anywhere = answer?.kind === 'weather' && !answer.place;
  const local = localSearch(anywhere ? `${query} near me` : query, home);
  const { results, loading, failed, reload } = useSearch(local?.web ?? query, page);
  const wanted = parseQuery(query);
  const first = page === 1;
  const kinds = (name: string): void => onOpen(searchUrl(query, TABS.find(([kind]) => kind === name)?.[2]));
  const item = (from: number, to?: number): React.JSX.Element[] =>
    results
      .slice(from, to)
      .map((result) => <ResultItem key={result.url} result={result} query={wanted} onOpen={onOpen} />);
  const ready = !loading && results.length > 0;
  return (
    <div className='grid grid-cols-[minmax(0,1fr)] gap-x-[76px] @3xl:grid-cols-[minmax(0,652px)] @5xl:grid-cols-[minmax(0,652px)_minmax(0,372px)]'>
      <div>
        {answer && <AnswerCard answer={answer} />}
        {first && local && !answer && <Places key={local.what} what={local.what} onOpen={onOpen} />}
        {first && ready && !answer && !local && (
          <OverviewBox key={query} query={query} results={results} onOpen={onOpen} />
        )}
        <div className='@5xl:hidden'>
          {first && ready && <KnowledgePanel query={query} results={results} onOpen={onOpen} />}
        </div>
        {loading && <Loading />}
        {ready && (
          <>
            {item(0, 2)}
            {first && !answer && !local && (
              <TopStories query={query} onOpen={onOpen} onMore={() => kinds('news')} />
            )}
            {item(2, 4)}
            {first && !answer && !local && <PeopleAlsoAsk query={query} results={results} onOpen={onOpen} />}
            {item(4, 7)}
            {first && !answer && !local && (
              <ImageStrip query={query} onOpen={onOpen} onMore={() => kinds('images')} />
            )}
            {item(7)}
          </>
        )}
        {!loading && !results.length && !answer && <Nothing query={query} failed={failed} onRetry={reload} />}
        {first && !loading && <Related query={query} onOpen={onOpen} />}
        <Pages query={query} page={page} more={results.length >= 8 && page < 8} onOpen={onOpen} />
      </div>
      <div className='hidden @5xl:block'>
        {first && ready && <KnowledgePanel query={query} results={results} onOpen={onOpen} />}
      </div>
    </div>
  );
}

function AiMode({ query, onOpen }: TabProps): React.JSX.Element {
  const { results, loading, failed, reload } = useSearch(query);
  if (loading) return <Loading />;
  if (!results.length) return <Nothing query={query} failed={failed} onRetry={reload} />;
  return <OverviewBox key={query} query={query} results={results} onOpen={onOpen} open />;
}

export function GoogleResults({
  params,
  onOpen
}: {
  params: URLSearchParams;
  onOpen: (url: string) => void;
}): React.JSX.Element {
  const query = (params.get('q') ?? '').trim();
  const kind = kindOf(params);
  const page = Math.max(1, Math.floor(Number(params.get('start') ?? 0) / 10) + 1);
  const scroller = useRef<HTMLDivElement>(null);
  const { home } = player.use((s) => ({ home: s.me?.home }));
  const at = params.toString();
  useEffect(() => void scroller.current?.scrollTo(0, 0), [at]);
  const extra = TABS.find(([one]) => one === kind)?.[2] ?? '';
  const props: TabProps = { query, onOpen };
  const full = kind === 'images';

  return (
    <div
      ref={scroller}
      data-page-title={`${query} - Google Search`}
      className='relative flex h-full flex-col overflow-y-auto bg-[#f1f3f4] font-roboto @3xl:bg-white dark:bg-[#171717] @3xl:dark:bg-[#1f1f1f]'
    >
      <header
        className={cn('shrink-0 border-b bg-white @3xl:sticky @3xl:top-0 @3xl:z-10 dark:bg-[#1f1f1f]', LINE)}
      >
        <div className='flex flex-wrap items-center gap-x-2 px-3 pt-3 @3xl:flex-nowrap @3xl:gap-x-0 @3xl:px-0 @3xl:pt-5'>
          <span className='flex flex-1 justify-start pl-1 @3xl:w-[180px] @3xl:flex-none @3xl:justify-center @3xl:pl-0'>
            <button aria-label='Google home' onClick={() => onOpen('https://www.google.com/')}>
              <GoogleLogo width={92} />
            </button>
          </span>
          <SearchField
            value={query}
            build={(text) => searchUrl(text, extra)}
            onOpen={onOpen}
            extra={
              <button
                aria-label='Search'
                className='hidden size-10 place-items-center border-l border-[#dadce0] text-[#4285f4] @3xl:grid dark:border-[#5f6368]'
                onClick={(event) => {
                  const text =
                    event.currentTarget.closest('[data-open]')?.querySelector('input')?.value ?? query;
                  onOpen(searchUrl(text, extra));
                }}
              >
                <Icon name='search' size={22} />
              </button>
            }
            className='order-last mt-3 h-11 w-full rounded-full border border-[#dadce0] bg-white shadow-[0_2px_8px_1px_rgb(64_60_67/0.18)] data-[open=true]:rounded-b-none @3xl:order-none @3xl:mt-0 @3xl:h-[46px] @3xl:w-[692px] @3xl:shrink dark:border-[#303134] dark:bg-[#303134] dark:shadow-none'
          />
          <span className='hidden flex-1 @3xl:block' />
          <span className='flex items-center gap-1 @3xl:pr-4'>
            <span className='hidden @3xl:block'>
              <AppsMenu onOpen={onOpen} />
            </span>
            <SignIn onOpen={onOpen} />
          </span>
        </div>
        <nav
          aria-label='Kinds of results'
          className='mt-1 flex overflow-x-auto px-1 font-google text-sm [scrollbar-width:none] @3xl:mt-3 @3xl:pl-[168px]'
        >
          {TABS.map(([one, label, parameters]) => (
            <button
              key={one}
              aria-current={one === kind ? 'page' : undefined}
              onClick={() => onOpen(searchUrl(query, parameters))}
              className={cn(
                'flex h-11 shrink-0 items-center gap-1.5 border-b-[3px] px-3',
                one === kind
                  ? 'border-[#1f1f1f] text-[#1f1f1f] dark:border-[#e8eaed] dark:text-[#e8eaed]'
                  : cn('border-transparent hover:border-[#dadce0] dark:hover:border-[#5f6368]', SOFT)
              )}
            >
              {one === 'ai' && <Sparkle size={16} />}
              {label}
            </button>
          ))}
          <button
            onClick={() => onOpen(mapsUrl(query))}
            className={cn(
              'h-11 shrink-0 border-b-[3px] border-transparent px-3 hover:border-[#dadce0] dark:hover:border-[#5f6368]',
              SOFT
            )}
          >
            Maps
          </button>
        </nav>
      </header>
      <main className={cn('flex-1', full ? 'relative' : 'pt-1.5 @3xl:pt-7 @3xl:pr-6 @3xl:pl-[180px]')}>
        {kind === 'all' && <AllTab key={`${query}${page}`} {...props} page={page} />}
        {kind === 'images' && <ImagesTab key={query} {...props} />}
        {!full && kind !== 'all' && (
          <div className='max-w-[720px]'>
            {kind === 'ai' && <AiMode {...props} />}
            {kind === 'news' && <NewsTab {...props} />}
            {kind === 'videos' && <VideosTab {...props} />}
            {kind === 'shopping' && <ShoppingTab {...props} />}
          </div>
        )}
      </main>
      {!full && (
        <footer className='mt-6 bg-[#f2f2f2] text-sm text-[#5e5e5e] dark:bg-[#171717] dark:text-[#9aa0a6]'>
          {home && (
            <p className={cn('border-b px-5 py-3.5 @3xl:pl-[180px]', LINE)}>
              {[home.city, home.region, home.country].filter(Boolean).join(', ')}
            </p>
          )}
          <p className='flex flex-wrap gap-x-7 gap-y-2 px-5 py-3.5 @3xl:pl-[180px]'>
            <button onClick={() => onOpen('https://support.google.com/websearch/')}>Help</button>
            <button onClick={() => onOpen('https://policies.google.com/privacy')}>Privacy</button>
            <button onClick={() => onOpen('https://policies.google.com/terms')}>Terms</button>
          </p>
        </footer>
      )}
    </div>
  );
}
