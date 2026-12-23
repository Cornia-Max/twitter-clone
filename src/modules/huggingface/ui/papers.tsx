import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { useMe } from '../engine/me';
import { hub } from '../engine/state';
import { useHub } from '../data/client';
import { time } from '../data/api';
import {
  A,
  btn,
  Empty,
  Face,
  Icon,
  link,
  mono,
  Offline,
  Pills,
  soft,
  useFollow,
  useNav,
  Waiting,
  wrap
} from './kit';
import { dateOf } from './format';
import { Ask } from './spaces';
import { NotFound } from './frame';
import type { Paper } from '../data/api';

const iso = (at: number): string => new Date(at).toISOString().slice(0, 10);

export function toggleUpvote(id: string): void {
  hub.set((s) => {
    if (s.upvotes[id]) delete s.upvotes[id];
    else s.upvotes[id] = clock.now();
  });
}

function Upvote({ paper }: { paper: Paper['paper'] }): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const mine = !!hub.use((s) => ({ at: s.upvotes[paper.id] })).at;
  return (
    <button
      type='button'
      aria-label='Upvote'
      aria-pressed={mine}
      onClick={() => (me ? toggleUpvote(paper.id) : navigate(`/login?next=/papers/${paper.id}`))}
      className={cn(
        'flex h-14 w-12 flex-none cursor-pointer flex-col items-center justify-center gap-1 self-start rounded-xl bg-white shadow-[0_10px_20px_#0000000a,0_2px_6px_#0000000a,0_0_1px_#00000040] dark:bg-[#141c2e]',
        mine && 'text-orange-500'
      )}
    >
      <Icon name='upvote' className='text-sm' />
      <span className='leading-none'>{(paper.upvotes ?? 0) + (mine ? 1 : 0)}</span>
    </button>
  );
}

export function Papers({ date }: { date?: string }): React.JSX.Element {
  const { query, navigate } = useNav();
  const search = query.get('q') ?? '';
  const latest = useHub<Paper[]>(search ? null : '/api/daily_papers?limit=50');
  // The newest list there is: a new day opens late, and the world may be days ahead of the real site.
  const newest = latest.data
    ?.map(({ paper }) => paper.submittedOnDailyAt?.slice(0, 10) ?? '')
    .sort()
    .at(-1);
  const today = newest || iso(clock.now());
  const shown = date && date < today ? date : today;
  const day = useHub<Paper[]>(!search && newest ? `/api/daily_papers?date=${shown}&limit=100` : null);
  const daily = newest ? day : latest;
  const before = iso(Date.parse(shown) - DAY);
  const results = useHub<Paper[]>(search ? `/api/papers/search?q=${encodeURIComponent(search)}` : null);
  const found = search ? results : daily;
  const label = new Date(`${shown}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  });
  const step =
    'flex size-8 cursor-pointer items-center justify-center bg-gray-200 hover:bg-gray-300 disabled:cursor-default disabled:opacity-50 dark:bg-gray-700 dark:hover:bg-gray-600';
  const go = (to: string): void => navigate(to >= today ? '/papers' : `/papers/date/${to}`);

  return (
    <main className={cn(wrap, 'mt-8 mb-20 flex-1 @3xl:mt-14')}>
      <div className='mb-8 grid items-center gap-4 @3xl:mb-12 @7xl:grid-cols-3'>
        <div>
          <h1 className='text-2xl font-bold @3xl:text-3xl'>Daily Papers</h1>
          <h2 className='flex items-center gap-1.5 text-gray-500 @7xl:text-lg'>
            by
            <A to='/akhaliq' className={link}>
              AK
            </A>
            and the research community
          </h2>
        </div>
        <Ask
          key={search}
          text={search}
          placeholder='Search any paper with AI'
          onAsk={(text) => navigate(text ? `/papers?q=${encodeURIComponent(text)}` : '/papers')}
        />
        <div className='flex items-center justify-between @7xl:justify-end'>
          <Pills
            small
            options={[{ id: 'daily', label: 'Daily' }]}
            value='daily'
            onChange={() => navigate('/papers')}
          />
          <div className='ml-6 flex items-center overflow-hidden rounded-lg bg-gray-100 dark:bg-gray-800'>
            <button type='button' aria-label='Day before' className={step} onClick={() => go(before)}>
              <Icon name='triangle-left' className='h-2' />
            </button>
            <span className='w-24 text-center text-sm font-semibold'>{label}</span>
            <button
              type='button'
              aria-label='Day after'
              disabled={shown >= today}
              className={step}
              onClick={() => go(iso(Date.parse(shown) + DAY))}
            >
              <Icon name='triangle-right' className='h-2' />
            </button>
          </div>
        </div>
      </div>
      {found.loading ? (
        <Waiting rows={6} />
      ) : found.failed ? (
        <Offline reload={found.reload} what='this day' />
      ) : found.data?.length ? (
        <div className='grid gap-5 @5xl:grid-cols-2 @7xl:grid-cols-3'>
          {found.data.map((entry) => (
            <PaperCard key={entry.paper.id} entry={entry} />
          ))}
        </div>
      ) : (
        <Empty>{search ? 'No papers found.' : 'No papers were submitted on this day.'}</Empty>
      )}
    </main>
  );
}

function PaperCard({ entry }: { entry: Paper }): React.JSX.Element {
  const { paper, submittedBy, organization } = entry;
  const to = `/papers/${paper.id}`;
  const media = entry.mediaUrls?.find((url) => /\.(png|jpe?g|webp|gif)$/i.test(url)) ?? entry.thumbnail;
  return (
    <article className='relative flex flex-col overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800'>
      <A to={to} className='block h-56 w-full overflow-hidden bg-white @3xl:h-64 dark:bg-gray-900'>
        {media && (
          <img
            src={media}
            alt=''
            loading='lazy'
            className='h-full w-full object-cover object-top opacity-80 dark:opacity-70 dark:invert'
          />
        )}
      </A>
      {submittedBy && (
        <span className='absolute top-56 right-2 z-1 -mt-8 flex h-6 items-center gap-1 rounded-md border border-gray-200 bg-white px-2 text-xs leading-none text-gray-700 shadow-xs @3xl:top-64 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400'>
          Submitted by
          <Face src={submittedBy.avatarUrl} name={submittedBy.name ?? submittedBy.user ?? ''} size={10} />
          {submittedBy.name ?? submittedBy.user}
        </span>
      )}
      <div className='relative -mt-2 flex flex-1 gap-6 bg-linear-to-b from-gray-50 to-white px-6 pt-8 pb-6 dark:from-gray-900 dark:to-[#0b0f19]'>
        <Upvote paper={paper} />
        <div className='min-w-0 flex-1'>
          <h3 className='mb-1 text-lg/6 font-semibold'>
            <A to={to} className='line-clamp-3 text-balance hover:underline'>
              {paper.title}
            </A>
          </h3>
          <div className='flex items-center justify-between gap-2'>
            {organization?.name ? (
              <A
                to={`/${organization.name}`}
                className='inline-flex min-w-0 items-center gap-1.5 rounded-full border border-blue-200/70 bg-blue-50 px-2 py-0.5 text-sm text-blue-700 dark:border-blue-500/20 dark:bg-blue-900/30 dark:text-blue-300'
              >
                <Face src={organization.avatar} name={organization.name} org />
                <span className='truncate'>{organization.fullname}</span>
              </A>
            ) : (
              <span className='truncate text-sm text-gray-500'>
                {(paper.authors ?? [])
                  .slice(0, 2)
                  .map(({ name }) => name)
                  .join(', ')}
              </span>
            )}
            <span className='flex items-center gap-2 text-sm text-gray-500'>
              {!!paper.githubStars && (
                <span className='flex items-center gap-1 rounded-md border border-gray-100 px-1 dark:border-gray-800'>
                  <Icon name='github' className='size-3' />
                  {paper.githubStars.toLocaleString('en-US')}
                </span>
              )}
              {!!entry.numComments && (
                <span className='flex items-center gap-1 rounded-md border border-gray-100 px-1 dark:border-gray-800'>
                  <Icon name='comments' />
                  {entry.numComments}
                </span>
              )}
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}

type Detail = Paper['paper'] & { linkedModels?: { id: string }[]; organization?: Paper['organization'] };

export function PaperPage({ id }: { id: string }): React.JSX.Element {
  const found = useHub<Detail>(`/api/papers/${id}`);
  const follow = useFollow();
  const paper = found.data;
  if (found.loading) return <Waiting rows={6} className={cn(wrap, 'flex-1 pt-12')} />;
  if (!paper)
    return found.failed ? (
      <Offline reload={found.reload} />
    ) : (
      <NotFound text='This paper is not on Hugging Face yet.' />
    );
  const published = time(paper.publishedAt);
  const side: [string, string | undefined][] = [
    ['View arXiv page', `https://arxiv.org/abs/${id}`],
    ['View PDF', `https://arxiv.org/pdf/${id}`],
    ['Project page', paper.projectPage],
    ['GitHub', paper.githubRepo]
  ];
  return (
    <main className={cn(wrap, 'grid flex-1 gap-8 pt-8 pb-20 @5xl:grid-cols-12 @5xl:pt-14')}>
      <section className='@5xl:col-span-8'>
        <p className='mb-2 flex items-center gap-2 text-sm text-gray-500'>
          <A to='/papers' className='hover:underline'>
            Papers
          </A>
          <span>/</span>
          <span className={mono}>arxiv: {id}</span>
          {published > 0 && <span>· Published on {dateOf(published)}</span>}
        </p>
        <h1 className='mb-4 text-2xl font-semibold text-balance @3xl:text-3xl'>{paper.title}</h1>
        <p className='mb-6 text-sm leading-6 text-gray-600 dark:text-gray-400'>
          Authors:{' '}
          {(paper.authors ?? [])
            .filter(({ hidden }) => !hidden)
            .map((author, i) => (
              <span key={author.name}>
                {i > 0 && ', '}
                {author.user?.user ? (
                  <A to={`/${author.user.user}`} className={link}>
                    {author.name}
                  </A>
                ) : (
                  author.name
                )}
              </span>
            ))}
        </p>
        {paper.ai_summary && (
          <div className='mb-6 rounded-lg border border-blue-100 bg-blue-50/60 p-4 text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200'>
            <p className='mb-1 text-xs font-semibold uppercase opacity-70'>AI-generated summary</p>
            {paper.ai_summary}
          </div>
        )}
        <h2 className='mb-2 text-xl font-semibold'>Abstract</h2>
        <p className='leading-7 text-gray-600 dark:text-gray-300'>{paper.summary}</p>
        {!!paper.ai_keywords?.length && (
          <p className='mt-6 flex flex-wrap gap-1.5'>
            {paper.ai_keywords.map((word) => (
              <A
                key={word}
                to={`/papers?q=${encodeURIComponent(word)}`}
                className='rounded-full border border-gray-200 px-2 text-sm text-gray-600 hover:bg-gray-50 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-gray-900'
              >
                {word}
              </A>
            ))}
          </p>
        )}
      </section>
      <aside className={cn('@5xl:col-span-4 @5xl:border-l @5xl:pl-6', soft)}>
        <div className='mb-6 flex items-center gap-4'>
          <Upvote paper={paper} />
          <span className='text-gray-500'>Upvote</span>
        </div>
        <div className='flex flex-col items-start gap-2'>
          {side.map(
            ([label, url]) =>
              url && (
                <button key={label} type='button' onClick={() => follow(url)} className={cn(btn, 'text-sm')}>
                  {label}
                </button>
              )
          )}
        </div>
        <h3 className='mt-8 mb-3 flex items-center text-lg font-semibold'>
          <Icon name='models' className='mr-2 text-gray-500' />
          Models citing this paper
        </h3>
        <A to={`/models?other=arxiv:${id}`} className={cn(link, 'text-gray-600 dark:text-gray-400')}>
          Browse models citing this paper
        </A>
      </aside>
    </main>
  );
}
