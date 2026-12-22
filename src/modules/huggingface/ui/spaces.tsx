import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { useHub } from '../data/client';
import { canSee } from '../engine/repos';
import { liveRepos, repos } from '../engine/state';
import { A, Empty, Icon, Offline, soft, SortMenu, useNav, Waiting, wrap } from './kit';
import { fromRecord, fromSpace, mergeInto, SpaceCard } from './cards';
import { Pages, useTrendingScores } from './browse';
import type { ListedSpace, SpacesPage } from '../data/api';
import type { IconName } from '../data/icons';
import type { Sort } from './cards';

const SORTS: { id: Sort; label: string }[] = [
  { id: 'trending', label: 'Trending' },
  { id: 'likes', label: 'Most likes' },
  { id: 'created', label: 'Recently created' },
  { id: 'modified', label: 'Recently updated' }
];

/** The strip of the real directory; each one is a question to its semantic search. */
const CATEGORIES: [string, IconName][] = [
  ['Reachy', 'topic-reachy'],
  ['Image Generation', 'topic-image-generation'],
  ['Video Generation', 'topic-video-generation'],
  ['Text Generation', 'topic-text-generation'],
  ['Language Translation', 'topic-language-translation'],
  ['Speech Synthesis', 'topic-speech-synthesis'],
  ['3D Modeling', 'topic-3d-modeling'],
  ['Music Generation', 'topic-music-generation'],
  ['Object Detection', 'topic-object-detection'],
  ['Text Analysis', 'topic-text-analysis'],
  ['Image Editing', 'topic-image-editing'],
  ['Code Generation', 'topic-code-generation'],
  ['Question Answering', 'topic-question-answering'],
  ['Data Visualization', 'topic-data-visualization'],
  ['Voice Cloning', 'topic-voice-cloning'],
  ['Background Removal', 'topic-background-removal'],
  ['Image Upscaling', 'topic-image-upscaling'],
  ['OCR', 'topic-ocr'],
  ['Document Analysis', 'topic-document-analysis'],
  ['Visual QA', 'topic-visual-qa'],
  ['Image Captioning', 'topic-image-captioning'],
  ['Chatbots', 'topic-chatbots'],
  ['Sentiment Analysis', 'topic-sentiment-analysis'],
  ['Text Summarization', 'topic-text-summarization'],
  ['Medical Imaging', 'topic-medical-imaging'],
  ['Financial Analysis', 'topic-financial-analysis'],
  ['Game AI', 'topic-game-ai'],
  ['Model Benchmarking', 'topic-model-benchmarking'],
  ['Fine Tuning Tools', 'topic-fine-tuning-tools'],
  ['Dataset Creation', 'topic-dataset-creation'],
  ['Pose Estimation', 'topic-pose-estimation'],
  ['Face Recognition', 'topic-face-recognition'],
  ['Anomaly Detection', 'topic-anomaly-detection'],
  ['Recommendation Systems', 'topic-recommendation-systems'],
  ['Character Animation', 'topic-character-animation'],
  ['Style Transfer', 'topic-style-transfer'],
  ['Agent Environment', 'topic-agent-environment']
];

/** Weeks as the Hub counts them: `2026-W52`. */
function isoWeek(monday: number): string {
  const thursday = new Date(monday + 3 * DAY);
  const first = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return `${thursday.getUTCFullYear()}-W${String(1 + Math.floor((+thursday - first) / (7 * DAY))).padStart(2, '0')}`;
}
const mondayOf = (at: number): number => {
  const day = Math.floor(at / DAY) * DAY;
  return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;
};

const grid = 'grid grid-cols-1 gap-x-4 gap-y-5 @3xl:grid-cols-3 @7xl:grid-cols-4';
const band =
  'inline-flex h-[2.1rem] items-center gap-1.5 rounded-full border border-gray-200/50 bg-linear-to-r pr-5 pl-4 leading-none font-semibold tracking-wide whitespace-nowrap @max-2xl:px-3 @max-2xl:text-sm dark:border-gray-800';
const chip =
  'flex items-center gap-1.5 rounded-full border border-gray-200/70 bg-linear-to-r px-3.5 py-2 leading-none whitespace-nowrap dark:border-gray-800';

export function Spaces(): React.JSX.Element {
  const { query, navigate } = useNav();
  repos.use();
  const sort = (query.get('sort') as Sort | null) ?? 'trending';
  const page = Math.max(0, Number(query.get('p')) || 0);
  const search = query.get('search') ?? '';
  const topic = query.get('category') ?? '';
  const author = query.get('author');
  const meaning = topic || (search && sort === 'trending' ? search : '');
  const asked = new URLSearchParams({ sort, withCount: 'true', p: String(page) });
  if (search) asked.set('search', search);
  if (author) asked.set('author', author);
  const listed = useHub<SpacesPage>(meaning ? null : `/spaces-json?${asked}`);
  const meant = useHub<ListedSpace[]>(
    meaning ? `/api/spaces/semantic-search?q=${encodeURIComponent(meaning)}` : null
  );
  const found = meaning ? meant : listed;
  const scores = useTrendingScores('space');
  const now = clock.now();
  const real = ((meaning ? meant.data : listed.data?.spaces) ?? []).map((item, i, all) => {
    const space = fromSpace(item);
    return { ...space, trending: scores.get(space.id) ?? all.length - i };
  });
  const words = (search || topic).toLowerCase().split(/\s+/).filter(Boolean);
  const ours = liveRepos()
    .filter(
      (repo) =>
        repo.type === 'space' &&
        canSee(repo) &&
        !repo.disabled &&
        (!author || repo.owner.toLowerCase() === author.toLowerCase()) &&
        words.every((word) =>
          `${repo.id} ${repo.meta.title ?? ''} ${repo.meta.short ?? ''}`.toLowerCase().includes(word)
        )
    )
    .map((repo) => fromRecord(repo, now))
    .filter((repo) => sort !== 'trending' || words.length > 0 || !!author || (repo.trending ?? 0) >= 1);
  const pages = meaning ? 1 : Math.min(Math.ceil((listed.data?.numTotalItems ?? 0) / 24), 100);
  const list = found.loading
    ? []
    : meaning
      ? [...ours, ...real]
      : mergeInto(real, ours, sort, page === 0, page >= pages - 1);
  const go = (patch: Record<string, string | null>): void => {
    const next = new URLSearchParams(query);
    if (!('p' in patch)) next.delete('p');
    for (const [name, value] of Object.entries(patch))
      if (value) next.set(name, value);
      else next.delete(name);
    navigate(`/spaces${String(next) ? `?${next}` : ''}`);
  };

  return (
    <main className='flex-1'>
      <div className={cn(wrap, 'flex flex-col justify-between py-6 @5xl:flex-row @5xl:items-end @5xl:pt-8')}>
        <div className='flex items-center gap-2.5 pb-4 @5xl:pb-0'>
          <A to='/spaces' className='-ml-1 flex items-center font-bold'>
            <Icon name='spaces-color' className='mr-1.5 size-8' />
            <h1 className='text-3xl'>Spaces</h1>
          </A>
          <span className='text-gray-400'>·</span>
          <p className='text-lg text-gray-500 @5xl:text-xl'>The AI App Directory</p>
        </div>
        <div className='flex flex-wrap items-center gap-1.5 @2xl:gap-2'>
          <A
            to='/new-space'
            className={cn(
              chip,
              'from-indigo-500/5 to-fuchsia-500/5 text-indigo-600 hover:from-indigo-500/10 dark:text-indigo-300'
            )}
          >
            <Icon name='new' className='size-2.5 text-indigo-500' />
            New Space
          </A>
          <A to='/pro' className={cn(chip, 'from-pink-500/5 via-green-500/5 to-yellow-500/5')}>
            <Icon name='get-pro' className='size-3.5' />
            Get PRO
          </A>
          <A
            to='/spaces/launch'
            className={cn(chip, 'from-gray-500/5 to-gray-500/5 text-gray-600 dark:text-gray-400')}
          >
            <Icon name='info' className='size-3' />
            Learn more
          </A>
        </div>
      </div>
      <div className={wrap}>
        <Ask
          key={search}
          text={search}
          onAsk={(text) => go({ search: text, category: null })}
          placeholder='Ask anything you want to do with AI'
        />
      </div>
      <div className={cn('border-b pt-1', soft)}>
        <div className={cn(wrap, 'flex gap-7 overflow-x-auto pt-6 pb-5 [scrollbar-width:none]')}>
          {CATEGORIES.map(([label, icon]) => (
            <button
              key={label}
              type='button'
              aria-pressed={topic === label}
              onClick={() => go({ category: topic === label ? null : label, search: null })}
              className={cn(
                'flex shrink-0 cursor-pointer flex-col items-center gap-1.5 text-[.82rem] leading-tight whitespace-nowrap',
                topic === label
                  ? 'text-indigo-700 dark:text-indigo-400'
                  : 'text-gray-500 hover:text-gray-700 dark:text-gray-300 dark:hover:text-gray-100'
              )}
            >
              <Icon name={icon} className='text-2xl' />
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={cn(wrap, 'pt-6 pb-16')}>
        {!meaning && !search && !author && sort === 'trending' && page === 0 && <Week />}
        <div className='mb-5 flex flex-wrap items-center gap-3'>
          <h2 className={cn(band, 'from-gray-500/5 to-gray-500/5')}>
            <Icon name={topic || search ? 'search' : 'list'} className='text-sm' />
            {topic ||
              (search
                ? `Results for "${search}"`
                : author
                  ? `Spaces by ${author}`
                  : `All running apps${sort === 'trending' ? ', trending first' : ''}`)}
          </h2>
          {!meaning && !!listed.data?.numTotalItems && (
            <span className='text-lg text-gray-400 @max-2xl:hidden'>
              {listed.data.numTotalItems.toLocaleString('en-US')}{' '}
              <span className='text-black dark:text-gray-200'>Spaces</span>
            </span>
          )}
          <span className='ml-auto' />
          {!meaning && <SortMenu small value={sort} options={SORTS} onChange={(id) => go({ sort: id })} />}
        </div>
        {found.loading ? (
          <Waiting rows={6} />
        ) : found.failed && !list.length ? (
          <Offline reload={found.reload} what='this list' />
        ) : list.length ? (
          <div className={grid}>
            {list.map((repo) => (
              <SpaceCard key={`${repo.provenance}${repo.id}`} repo={repo} />
            ))}
          </div>
        ) : (
          <Empty>No Spaces match.</Empty>
        )}
        <Pages page={page} pages={pages} onChange={(p) => go({ p: String(p) })} />
      </div>
    </main>
  );
}

/** The eight Spaces the Hub's team picked for a week; back and forth through the weeks. */
function Week(): React.JSX.Element | null {
  const current = mondayOf(clock.now());
  const [monday, setMonday] = useState(current);
  const { data, loading, failed } = useHub<ListedSpace[]>(
    `/api/spaces/featured${monday === current ? '' : `?date=${isoWeek(monday)}`}`
  );
  if (failed && monday === current) return null;
  const step =
    'grid size-[2.1rem] cursor-pointer place-items-center text-gray-400 hover:text-gray-800 disabled:cursor-not-allowed disabled:text-gray-200 dark:text-gray-300 dark:hover:text-white dark:disabled:text-gray-600';
  return (
    <section className='mb-8'>
      <header className='mb-5 flex flex-wrap items-center gap-2.5'>
        <h2
          className={cn(band, 'from-pink-500/5 to-orange-500/5 dark:from-pink-500/10 dark:to-orange-500/10')}
        >
          <Icon name='fire' />
          Spaces of the week
        </h2>
        <div className='flex h-[2.1rem] items-center rounded-full border border-gray-200/50 dark:border-gray-800'>
          <button
            type='button'
            aria-label='Week before'
            className={step}
            onClick={() => setMonday(monday - 7 * DAY)}
          >
            <Icon name='chevron-left' />
          </button>
          <span className='-mx-1.5 grid h-[2.1rem] place-items-center rounded-full border border-gray-200/50 bg-gray-500/5 px-4 text-sm whitespace-nowrap text-gray-600 dark:border-gray-800 dark:text-gray-300'>
            {new Date(monday).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'UTC'
            })}
          </span>
          <button
            type='button'
            aria-label='Week after'
            disabled={monday >= current}
            className={step}
            onClick={() => setMonday(monday + 7 * DAY)}
          >
            <Icon name='chevron-right' />
          </button>
        </div>
      </header>
      {loading ? (
        <Waiting rows={4} />
      ) : data?.length ? (
        <div className={grid}>
          {data.map((item) => (
            <SpaceCard key={item.id} repo={fromSpace(item)} />
          ))}
        </div>
      ) : (
        <Empty>
          {failed ? 'The picks of that week cannot be read right now.' : 'Nothing was picked that week.'}
        </Empty>
      )}
    </section>
  );
}

export function Ask({
  text,
  onAsk,
  placeholder
}: {
  text: string;
  onAsk: (text: string) => void;
  placeholder: string;
}): React.JSX.Element {
  const [draft, setDraft] = useState(text);
  return (
    <form
      className='relative flex w-full items-center'
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(draft.trim());
      }}
    >
      <Icon name='search' className='absolute left-4 text-gray-700 dark:text-gray-300' />
      <input
        type='search'
        aria-label={placeholder}
        placeholder={placeholder}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className='min-w-0 flex-1 rounded-full border border-gray-200 bg-white py-2.5 pr-12 pl-10 shadow-[0_4px_10px_#0000000a] outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-blue-500/30 @2xl:text-lg dark:border-gray-800 dark:bg-[#141c2e] dark:focus:ring-blue-500 [&::-webkit-search-cancel-button]:hidden'
      />
      {draft && (
        <button
          type='button'
          aria-label='Clear'
          onClick={() => {
            setDraft('');
            onAsk('');
          }}
          className='absolute right-3 grid size-7 cursor-pointer place-items-center rounded-full border border-gray-300 bg-gray-200 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300'
        >
          <Icon name='close' />
        </button>
      )}
    </form>
  );
}
