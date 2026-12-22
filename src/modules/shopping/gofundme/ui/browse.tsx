import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { BrainError } from '@/brain';
import { usePlayer } from '@/world/player';
import { CATEGORIES, categoryOf } from '../engine/categories';
import { causesFor, findCauses, listKey } from '../engine/causes';
import { gone } from '../engine/causes';
import { causes, gofundme } from '../engine/state';
import css from './gofundme.module.css';
import { Button, CardGhost, CauseCard, Cover, dollars, Go, Problem, TextButton, useCovers } from './kit';
import { Drawing, Icon } from './icons';
import { useSite } from './site';
import type { Cause, MyCampaign } from '../engine/types';

/** The fundraisers of a list, found by Claude the first time somebody looks. */
function useList(input: { query?: string; category?: string }): {
  list: Cause[];
  busy: boolean;
  problem: string | null;
  retry: () => void;
} {
  const key = listKey(input);
  causes.use((s) => ({ byId: s.byId, lists: s.lists }));
  const [state, setState] = useState<{ key: string; busy: boolean; problem: string | null }>({
    key: '',
    busy: true,
    problem: null
  });
  const { query, category } = input;
  const load = useCallback((): void => {
    setState({ key, busy: true, problem: null });
    findCauses({ query, category })
      .then(() => setState({ key, busy: false, problem: null }))
      .catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
        setState({ key, busy: false, problem: error.message });
      });
  }, [key, query, category]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- looks once per list
  useEffect(load, [load]);
  const mine = state.key === key;
  return {
    list: causesFor(input),
    busy: !mine || state.busy,
    problem: mine ? state.problem : null,
    retry: load
  };
}

function Grid({
  list,
  busy,
  problem,
  retry,
  lead
}: ReturnType<typeof useList> & { lead?: boolean }): React.JSX.Element {
  useCovers(list);
  if (!list.length && problem)
    return (
      <div className='max-w-[520px] space-y-3'>
        <Problem>{problem}</Problem>
        <Button tone='white' size='s' onClick={retry}>
          Try again
        </Button>
      </div>
    );
  const ghosts = busy && !list.length;
  return (
    <div className='grid grid-cols-1 gap-x-5 gap-y-9 @lg:grid-cols-2 @3xl:grid-cols-4'>
      {ghosts
        ? Array.from({ length: 8 }, (_, i) => <CardGhost key={i} />)
        : list.map((cause, i) =>
            lead && i === 0 ? (
              <div key={cause.id} className='@lg:col-span-2 @lg:row-span-2'>
                <CauseCard cause={cause} large />
              </div>
            ) : (
              <CauseCard key={cause.id} cause={cause} />
            )
          )}
    </div>
  );
}

/** Three photos in a shallow arc under the headline. */
function Arc({ list }: { list: Cause[] }): React.JSX.Element {
  useCovers(list);
  const { go, wide } = useSite();
  const shapes = [
    { left: '-9%', width: '37%', turn: '-7deg', top: '9%' },
    { left: '30%', width: '40%', turn: '0deg', top: '0' },
    { left: '72%', width: '37%', turn: '7deg', top: '9%' }
  ];
  return (
    <div
      className='relative mx-auto h-[240px] w-full overflow-hidden @3xl:h-[330px]'
      style={{ maxWidth: wide ? 1400 : undefined }}
    >
      {shapes.map(({ left, width, turn, top }, i) => {
        const cause = list[i];
        return (
          <button
            key={left}
            type='button'
            aria-label={cause?.title ?? 'Browse fundraisers'}
            onClick={() => go(cause ? `/f/${cause.slug}` : '/discover')}
            className='absolute h-[340px] overflow-hidden rounded-[44px] @3xl:h-[420px]'
            style={{ left, width, top, transform: `rotate(${turn})` }}
          >
            <Cover
              item={
                cause?.svg
                  ? {
                      id: cause.id,
                      kind: 'svg',
                      url: `data:image/svg+xml,${encodeURIComponent(cause.svg)}`,
                      provenance: 'simulated'
                    }
                  : null
              }
              category={cause?.category ?? (['community', 'animal', 'family'] as const)[i]}
              className='size-full'
            />
          </button>
        );
      })}
    </div>
  );
}

const FACTS = [
  ['fast', 'Quick to start', 'It takes a few minutes. You set a goal, tell your story and add a photo.'],
  [
    'fees',
    'No fee to start',
    'GoFundMe keeps nothing of what you raise. Payment processing is 2.9% + $0.30 per donation.'
  ],
  [
    'guarantee',
    'Donations protected',
    'If something is not right, donors get their money back for up to a year.'
  ]
] as const;

export function Home(): React.JSX.Element {
  const { go, app } = useSite();
  const found = useList({});
  const home = usePlayer()?.home;
  const near = found.list.filter(
    ({ place }) => home && (place.includes(home.city) || (!!home.region && place.includes(home.region)))
  );
  const others = found.list.filter((cause) => !near.includes(cause));
  return (
    <div>
      <section className={cn('px-5 text-center', app ? 'pt-8' : 'pt-14')}>
        <span className='inline-block rounded bg-[#ccf88e] px-2.5 py-1 text-[14px] leading-4 font-bold text-[#274a34]'>
          #1 crowdfunding platform
        </span>
        <h1
          className={cn(
            css.display,
            'mx-auto mt-6 max-w-[640px] text-[56px] leading-[.98] tracking-[-.04em] @3xl:text-[84px]'
          )}
        >
          Where successful fundraisers start
        </h1>
        <Button size='l' className='mt-8' onClick={() => go('/start')}>
          Start a GoFundMe
        </Button>
        <div className='-mx-5 mt-10'>
          <Arc list={found.list.slice(0, 3)} />
        </div>
      </section>
      <div className='mx-auto max-w-[1152px] px-5 @3xl:px-6'>
        <section className='mt-12 grid grid-cols-1 gap-8 @3xl:grid-cols-3'>
          {FACTS.map(([icon, title, text]) => (
            <div key={title} className='flex gap-4 @3xl:block'>
              <Drawing name={icon} size={48} className='shrink-0 text-[#274a34]' />
              <div>
                <h2 className='text-[20px] leading-7 font-bold @3xl:mt-3'>{title}</h2>
                <p className='text-[#6f6f6f]'>{text}</p>
              </div>
            </div>
          ))}
        </section>
        <Mine />
        {near.length > 0 && home && (
          <section className='mt-14'>
            <h2 className={cn(css.display, 'mb-6 text-[32px] leading-9')}>Happening near you</h2>
            <Grid {...found} list={near} />
          </section>
        )}
        <section className='mt-14'>
          <div className='mb-6 flex items-end justify-between gap-4'>
            <h2 className={cn(css.display, 'text-[32px] leading-9')}>
              Discover fundraisers inspired by what you care about
            </h2>
            <Go to='/discover' className='shrink-0 pb-0.5 font-bold'>
              See all
            </Go>
          </div>
          <Grid {...found} list={others} lead={others.length > 4} />
        </section>
      </div>
    </div>
  );
}

const online = ({ status, hidden }: MyCampaign): boolean => status === 'live' && !hidden;

function Mine(): React.JSX.Element | null {
  const { go } = useSite();
  const own = gofundme.use((s) => s.campaigns).filter(online);
  if (!own.length) return null;
  return (
    <section className='mt-12 rounded-3xl bg-[#eefbdd] p-5 @3xl:p-6'>
      <h2 className='mb-3 text-[20px] leading-7 font-bold'>Your fundraiser</h2>
      {own.slice(0, 2).map((campaign) => (
        <button
          key={campaign.id}
          type='button'
          onClick={() => go(`/manage/${campaign.id}`)}
          className='flex w-full items-center gap-4 py-1.5 text-left'
        >
          <Cover
            item={campaign.cover}
            category={campaign.category}
            className='h-16 w-24 shrink-0 rounded-xl'
          />
          <span className='min-w-0 flex-1'>
            <b className='line-clamp-1'>{campaign.title}</b>
            <span className='text-[15px] text-[#424242]'>
              {dollars(campaign.raisedCents)} raised of {dollars(campaign.goalCents)}
            </span>
          </span>
          <Icon name='chevron-right' size={16} />
        </button>
      ))}
    </section>
  );
}

export function Discover(): React.JSX.Element {
  const { parts, go } = useSite();
  const category = categoryOf(parts[1] ?? '');
  return category ? (
    <CategoryPage id={category.id} name={category.plural} />
  ) : (
    <Overview start={() => go('/start')} />
  );
}

function Overview({ start }: { start: () => void }): React.JSX.Element {
  const [all, setAll] = useState(false);
  const found = useList({});
  return (
    <div className='mx-auto max-w-[1152px] px-5 pt-8 @3xl:px-6 @3xl:pt-16'>
      <h1
        className={cn(
          css.display,
          'max-w-[680px] text-[48px] leading-none tracking-[-.04em] @3xl:text-[78px]'
        )}
      >
        Browse fundraisers by category
      </h1>
      <p className='mt-5 max-w-[680px] text-[20px] leading-7 text-[#6f6f6f] @3xl:text-[24px] @3xl:leading-9'>
        People around the world are raising money for what they are passionate about.
      </p>
      <Button className='mt-7' onClick={start}>
        Start a GoFundMe
      </Button>
      <div className='mt-12 grid grid-cols-3 gap-x-3 gap-y-6 @2xl:grid-cols-6 @3xl:gap-x-10'>
        {CATEGORIES.slice(0, all ? undefined : 12).map(({ id, name }) => (
          <Go key={id} to={`/discover/${id}`} plain className='group text-center'>
            <span className='grid aspect-square place-items-center rounded-lg bg-[#fafafa] group-hover:bg-[#eefbdd]'>
              <Drawing name={id} className='size-10 @3xl:size-[52px]' />
            </span>
            <span className='mt-2.5 block group-hover:underline'>{name}</span>
          </Go>
        ))}
      </div>
      {!all && (
        <p className='mt-7 text-center'>
          <TextButton className='font-bold' onClick={() => setAll(true)}>
            Show more categories
          </TextButton>
        </p>
      )}
      <h2 className={cn(css.display, 'mt-14 mb-6 text-[32px] leading-9')}>Fundraisers to explore</h2>
      <Grid {...found} />
    </div>
  );
}

function CategoryPage({ id, name }: { id: string; name: string }): React.JSX.Element {
  const { go } = useSite();
  const found = useList({ category: id });
  return (
    <div className='mx-auto max-w-[1152px] px-5 pt-6 @3xl:px-6 @3xl:pt-10'>
      <Go to='/discover' plain className='inline-flex items-center gap-1.5 text-[14px] hover:underline'>
        <Icon name='chevron-left' size={12} /> All categories
      </Go>
      <div className='mt-4 mb-9 flex flex-wrap items-end justify-between gap-4'>
        <h1 className={cn(css.display, 'text-[40px] leading-[1.05] @3xl:text-[56px]')}>{name}</h1>
        <Button onClick={() => go(`/create?category=${id}`)}>Start a GoFundMe</Button>
      </div>
      <Grid {...found} />
    </div>
  );
}

export function Search(): React.JSX.Element {
  const { params, go } = useSite();
  const query = params.get('q')?.trim() ?? '';
  const [text, setText] = useState(query);
  const [filter, setFilter] = useState<'all' | 'close' | 'new'>('all');
  return (
    <div className='mx-auto max-w-[1152px] px-5 pt-4 @3xl:px-6'>
      <form
        role='search'
        className='mx-auto flex h-12 max-w-[556px] items-center gap-3 rounded-full bg-[#f5f5f5] px-4 focus-within:shadow-[inset_0_0_0_2px_#274a34]'
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) go(`/s?q=${encodeURIComponent(text.trim())}`, { replace: !!query });
        }}
      >
        <Icon name='search' size={16} />
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          autoFocus={!query}
          enterKeyHint='search'
          aria-label='Search for fundraisers'
          placeholder='Search for names, titles or places'
          className='min-w-0 flex-1 bg-transparent outline-none'
        />
        {text && (
          <button
            type='button'
            aria-label='Clear'
            onClick={() => setText('')}
            className='grid size-8 place-items-center'
          >
            <Icon name='close' size={14} />
          </button>
        )}
      </form>
      {query ? (
        <Results key={query} query={query} filter={filter} setFilter={setFilter} />
      ) : (
        <div className='mx-auto mt-8 max-w-[556px]'>
          <h2 className='mb-3 font-bold'>Browse by category</h2>
          <div className='flex flex-wrap gap-2'>
            {CATEGORIES.map(({ id, name }) => (
              <Button key={id} size='s' tone='white' onClick={() => go(`/discover/${id}`)}>
                {name}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const FILTERS = [
  ['all', 'Fundraisers'],
  ['new', 'Just launched'],
  ['close', 'Close to goal']
] as const;

function Results({
  query,
  filter,
  setFilter
}: {
  query: string;
  filter: 'all' | 'close' | 'new';
  setFilter: (filter: 'all' | 'close' | 'new') => void;
}): React.JSX.Element {
  const { go } = useSite();
  const found = useList({ query });
  const own = gofundme
    .use((s) => s.campaigns)
    .filter((c) => online(c) && `${c.title} ${c.organizer}`.toLowerCase().includes(query.toLowerCase()));
  const list = found.list
    .filter((cause) => !gone(cause))
    .sort((a, b) =>
      filter === 'new'
        ? b.createdAt - a.createdAt
        : filter === 'close'
          ? (b.donors * b.typicalCents) / b.goalCents - (a.donors * a.typicalCents) / a.goalCents
          : 0
    );
  return (
    <>
      <div className='mt-4 mb-7 flex flex-wrap gap-2'>
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type='button'
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={cn(
              'h-8 rounded-full px-4 text-[14px] font-bold',
              filter === id
                ? 'bg-[#274a34] text-[#ccf88e]'
                : 'shadow-[inset_0_0_0_1px_#b7b7b6] hover:bg-[#f5f5f5]'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {own.map((campaign) => (
        <button
          key={campaign.id}
          type='button'
          onClick={() => go(`/f/${campaign.slug}`)}
          className='mb-6 flex w-full items-center gap-4 rounded-2xl bg-[#f5f5f5] p-3 text-left'
        >
          <Cover
            item={campaign.cover}
            category={campaign.category}
            className='h-20 w-32 shrink-0 rounded-xl'
          />
          <span className='min-w-0'>
            <b className='line-clamp-2'>{campaign.title}</b>
            <span className='text-[15px] text-[#6f6f6f]'>
              by {campaign.organizer} · {dollars(campaign.raisedCents)} raised
            </span>
          </span>
        </button>
      ))}
      <Grid {...found} list={list} />
    </>
  );
}
