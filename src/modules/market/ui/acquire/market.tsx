import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { Bookmark, Search, SlidersHorizontal } from 'lucide-react';
import { DAY, clock } from '@/kernel/clock';
import { brainAvailable } from '@/brain';
import { usd } from '@/world/money';
import { compact, timeAgo } from '@/ui/format';
import { Menu } from '@/ui/menu';
import {
  listings,
  openMarketplace,
  publicText,
  toggleSaved,
  TYPES,
  updateListings
} from '../../deals/listings';
import { Btn, Chip } from '../deals/look';
import type { Listing } from '../../deals/listings';

export const short = (cents: number): string =>
  Math.abs(cents) >= 100_000 ? `${cents < 0 ? '-' : ''}$${compact(Math.abs(cents) / 100)}` : usd(cents);

const SORTS = {
  recent: ['Recently listed', (a: Listing, b: Listing) => b.postedAt - a.postedAt],
  low: ['Asking price, low to high', (a: Listing, b: Listing) => a.askCents - b.askCents],
  high: ['Asking price, high to low', (a: Listing, b: Listing) => b.askCents - a.askCents],
  profit: ['TTM profit', (a: Listing, b: Listing) => b.profitCents - a.profitCents],
  multiple: ['Lowest profit multiple', (a: Listing, b: Listing) => multiple(a) - multiple(b)]
} as const;
const multiple = (l: Listing): number => (l.profitCents > 0 ? l.askCents / l.profitCents : Infinity);

const STEPS = [0, 10e3, 25e3, 50e3, 100e3, 250e3, 500e3, 1e6, 2.5e6, 5e6].map((usdValue) => usdValue * 100);
interface Filter {
  from: number;
  to: number;
  types: string[];
  text: string;
  most: string;
}
const EMPTY: Filter = { from: 0, to: STEPS.length - 1, types: [], text: '', most: '' };
const PRICES = [100e3, 500e3, 1e6, 5e6].map((v) => v * 100);

const fits = (l: Listing, f: Filter): boolean =>
  (f.from === 0 || l.profitCents >= STEPS[f.from]) &&
  (f.to === STEPS.length - 1 || l.profitCents <= STEPS[f.to]) &&
  (!f.types.length || f.types.includes(l.type)) &&
  (!f.most || l.askCents <= Number(f.most)) &&
  `${l.headline} ${l.description} ${l.type} ${l.country} ${l.techStack.join(' ')}`
    .toLowerCase()
    .includes(f.text.trim().toLowerCase());

export function Market({ navigate }: { navigate: (path: string) => void }): React.JSX.Element {
  const { items, loading, problem } = listings.use((s) => ({
    items: s.items,
    loading: s.loading,
    problem: s.problem
  }));
  const [filter, setFilter] = useState(EMPTY);
  const [draft, setDraft] = useState(EMPTY);
  const [sort, setSort] = useState<keyof typeof SORTS>('recent');
  const [open, setOpen] = useState(false);
  useEffect(openMarketplace, []);
  const live = useMemo(
    () =>
      Object.values(items).filter((l) => !l.direct && (l.status === 'live' || l.status === 'under_offer')),
    [items]
  );
  const shown = live.filter((l) => fits(l, filter)).sort(SORTS[sort][1]);
  const count = live.filter((l) => fits(l, draft)).length;
  const fresh = live.filter((l) => clock.now() - l.postedAt < 7 * DAY).length;
  const patch = (part: Partial<Filter>): void => setDraft({ ...draft, ...part });
  const words = (part: string): void => {
    setDraft({ ...draft, text: part });
    setFilter({ ...filter, text: part });
  };

  return (
    <div className='grid items-start gap-8 @4xl:grid-cols-[288px_minmax(0,1fr)]'>
      <aside className={cn('rounded-[0_26px_26px_26px] bg-[#eaefff] p-6', !open && 'hidden @4xl:block')}>
        <div className='flex items-baseline justify-between gap-3'>
          <h2 className='text-[16px] font-bold text-[#25224a]'>Filter by profit</h2>
          <span className='text-[12px] text-[#7f798d]'>
            {count} {count === 1 ? 'startup' : 'startups'} shown
          </span>
        </div>
        <Range draft={draft} patch={patch} />
        <h3 className='mt-7 mb-3 text-[13px] font-bold text-[#25224a]'>Startup type</h3>
        <div className='grid grid-cols-2 gap-x-3 gap-y-2.5'>
          {TYPES.map((type) => (
            <label key={type} className='flex cursor-pointer items-center gap-2 text-[13px]'>
              <input
                type='checkbox'
                checked={draft.types.includes(type)}
                onChange={() =>
                  patch({
                    types: draft.types.includes(type)
                      ? draft.types.filter((t) => t !== type)
                      : [...draft.types, type]
                  })
                }
                className='size-4 shrink-0 accent-[#3e50f7]'
              />
              {type}
            </label>
          ))}
        </div>
        <label className='mt-6 block text-[13px] font-bold text-[#25224a]'>
          Highest asking price
          <select
            value={draft.most}
            onChange={(e) => patch({ most: e.target.value })}
            className='mt-2.5 h-10 w-full rounded-[9px] border border-[#afbffc] bg-white px-3 text-[13px] font-medium text-[#464154]'
          >
            <option value=''>Any price</option>
            {PRICES.map((p) => (
              <option key={p} value={p}>
                {short(p)}
              </option>
            ))}
          </select>
        </label>
        <div className='mt-6 flex items-center gap-5'>
          <Btn
            onClick={() => {
              setFilter(draft);
              setOpen(false);
            }}
          >
            Apply filter
          </Btn>
          <button
            type='button'
            onClick={() => {
              setDraft(EMPTY);
              setFilter(EMPTY);
            }}
            className='text-[13px] font-medium text-[#7f798d] hover:text-[#25224a]'
          >
            Clear filter
          </button>
        </div>
      </aside>
      <section className='min-w-0'>
        <div className='flex items-end justify-between gap-4'>
          <div>
            <h1 className='text-[28px] leading-9 font-bold tracking-[-0.3px] text-[#25224a]'>
              Startups for sale
            </h1>
            <p className='mt-1 text-[13px] text-[#7f798d]'>
              {fresh > 0
                ? `+${fresh} new ${fresh === 1 ? 'listing' : 'listings'} this week`
                : loading && !live.length
                  ? 'Looking for startups…'
                  : `${live.length} ${live.length === 1 ? 'listing' : 'listings'}`}
            </p>
          </div>
          <Menu
            align='end'
            trigger={
              <button
                type='button'
                className='hidden h-9 items-center rounded-[0_9px_9px_9px] border border-[#bfbcc6] px-3.5 text-[13px] font-medium text-[#25224a] @lg:flex'
              >
                {SORTS[sort][0]}
              </button>
            }
            items={(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((key) => ({
              label: SORTS[key][0],
              checked: key === sort,
              onSelect: () => setSort(key)
            }))}
          />
        </div>
        <div className='my-5 flex gap-2.5'>
          <label className='relative block min-w-0 flex-1'>
            <Search size={17} className='absolute top-1/2 left-3.5 -translate-y-1/2 text-[#7f798d]' />
            <input
              value={filter.text}
              onChange={(e) => words(e.target.value)}
              placeholder='Search by keyword, type or technology'
              className='h-11 w-full rounded-[9px] border border-dotted border-[#8b8798] pr-3 pl-10 text-[14px] text-[#25224a] outline-none placeholder:text-[#7f798d] focus:border-solid focus:border-[#3e50f7]'
            />
          </label>
          <button
            type='button'
            aria-label='Filter'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className='grid size-11 shrink-0 place-items-center rounded-[0_9px_9px_9px] border border-[#25224a] text-[#25224a] @4xl:hidden'
          >
            <SlidersHorizontal size={18} />
          </button>
        </div>
        <div className='space-y-3'>
          {shown.map((l) => (
            <Row key={l.id} listing={l} open={() => navigate(`/startups/${l.id}`)} />
          ))}
        </div>
        {loading && (
          <div role='status' aria-label='Loading' className='mt-3 space-y-3'>
            {(live.length ? [0] : [0, 1, 2, 3]).map((i) => (
              <div key={i} className='h-[132px] animate-pulse rounded-[0_16px_16px_16px] bg-[#eef2fe]' />
            ))}
          </div>
        )}
        {!loading && !shown.length && (
          <div className='rounded-[0_26px_26px_26px] bg-[#eef2fe] p-8'>
            <b className='text-[16px] text-[#25224a]'>
              {live.length ? 'No startup fits these filters' : 'There are no listings yet'}
            </b>
            {!live.length && (
              <p className='mt-1.5 text-[14px] leading-[22px]'>
                {!brainAvailable('live')
                  ? 'Founders list here once Claude is connected in the settings of this phone.'
                  : (problem ?? 'New listings come in during the day.')}
              </p>
            )}
            {live.length ? (
              <Btn
                tone='line'
                className='mt-5'
                onClick={() => {
                  setDraft(EMPTY);
                  setFilter(EMPTY);
                }}
              >
                Clear filter
              </Btn>
            ) : (
              brainAvailable('live') && (
                <Btn className='mt-5' onClick={() => void updateListings('live')}>
                  Try again
                </Btn>
              )
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Range({
  draft,
  patch
}: {
  draft: Filter;
  patch: (part: Partial<Filter>) => void;
}): React.JSX.Element {
  const last = STEPS.length - 1;
  const at = (i: number): string => `${(i / last) * 100}%`;
  const slider =
    'pointer-events-none absolute inset-x-0 top-0 h-5 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-[18px] [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[#3e50f7] [&::-webkit-slider-thumb]:bg-white';
  return (
    <div className='mt-5'>
      <div className='mb-2 flex justify-between text-[12px] text-[#7f798d]'>
        <span>$0</span>
        <span>$5M+</span>
      </div>
      <div className='relative h-5'>
        <span className='absolute top-[9px] h-0.5 w-full bg-[#c9d2ee]' />
        <span
          className='absolute top-[9px] h-0.5 bg-[#3e50f7]'
          style={{ left: at(draft.from), right: `calc(100% - ${at(draft.to)})` }}
        />
        <input
          type='range'
          aria-label='Lowest profit'
          min={0}
          max={last}
          value={draft.from}
          onChange={(e) => patch({ from: Math.min(Number(e.target.value), draft.to - 1) })}
          className={slider}
        />
        <input
          type='range'
          aria-label='Highest profit'
          min={0}
          max={last}
          value={draft.to}
          onChange={(e) => patch({ to: Math.max(Number(e.target.value), draft.from + 1) })}
          className={slider}
        />
      </div>
      <p className='mt-1.5 text-center text-[13px] font-medium text-[#3e50f7]'>
        {draft.from === 0 && draft.to === last
          ? 'Any profit'
          : `${short(STEPS[draft.from])} to ${draft.to === last ? 'any' : short(STEPS[draft.to])}`}
      </p>
    </div>
  );
}

export function Row({
  listing: l,
  open,
  status,
  tinted
}: {
  listing: Listing;
  open: () => void;
  status?: string;
  tinted?: boolean;
}): React.JSX.Element {
  const saved = listings.use((s) => s.saved.includes(l.id));
  return (
    <article
      className={cn(
        'relative rounded-[0_16px_16px_16px] transition-colors',
        tinted ? 'bg-[#cbd5f0] hover:bg-[#c1cdec]' : 'bg-[#eef2fe] hover:bg-[#e4eaff]'
      )}
    >
      <button
        type='button'
        onClick={open}
        className='grid w-full gap-4 p-5 pr-14 text-left @3xl:grid-cols-[minmax(0,1fr)_300px] @3xl:gap-8'
      >
        <span className='min-w-0'>
          <span className='flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5'>
            <span className='text-[#7f798d]'>Startup type</span>
            <b className='font-medium text-[#464154]'>{l.type}</b>
            {status ? (
              <Chip tone='accent'>{status}</Chip>
            ) : (
              l.status === 'under_offer' && <Chip>Under offer</Chip>
            )}
            {l.status === 'sold' && <Chip>Sold</Chip>}
          </span>
          <span className='mt-2 line-clamp-2 text-[16px] leading-[23px] font-bold text-[#25224a]'>
            {l.access === 'granted' ? `${l.name}: ` : ''}
            {publicText(l, l.headline)}
          </span>
          <span className='mt-2 block text-[12px] text-[#7f798d]'>
            {l.country} · founded {l.foundedYear} · {timeAgo(l.postedAt)}
          </span>
        </span>
        <span className='grid grid-cols-3 items-center gap-3'>
          {(
            [
              ['Asking price', l.askCents],
              ['TTM revenue', l.revenueCents],
              ['TTM profit', l.profitCents]
            ] as const
          ).map(([name, cents]) => (
            <span key={name}>
              <span className='block text-[12px] leading-4 whitespace-nowrap text-[#7f798d]'>{name}</span>
              <span className='mt-1.5 block text-[16px] leading-5 font-bold text-[#25224a]'>
                {short(cents)}
              </span>
            </span>
          ))}
        </span>
      </button>
      <button
        type='button'
        aria-label={saved ? 'Remove from saved' : 'Save'}
        aria-pressed={saved}
        onClick={() => toggleSaved(l.id)}
        className='absolute top-3 right-3 grid size-9 place-items-center rounded-full text-[#3e50f7] hover:bg-white/60'
      >
        <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
      </button>
    </article>
  );
}
