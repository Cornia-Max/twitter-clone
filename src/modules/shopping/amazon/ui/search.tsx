import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { SlidersHorizontal, X } from 'lucide-react';
import { BrainError, brainAvailable } from '@/brain';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import { useAddress } from '../engine/cart';
import { filterCount, narrow, NO_FILTERS, sorted, SORTS } from '../engine/filters';
import { priceOf, stockOf } from '../engine/pricing';
import { usePrime } from '../engine/prime';
import { allProducts, opinionOf, useOpinion } from '../engine/products';
import { rateUnrated, resultsFor, stockUp } from '../engine/search';
import { shelves } from '../engine/state';
import { DEPARTMENTS } from '../engine/types';
import css from './amazon.module.css';
import { FilterList } from './filters';
import { Button, DealBadge, Go, Note, Picture, PriceLine, RatingLine, Select, useDrawings } from './kit';
import { AddButton, DeliveryText, StockText } from './pieces';
import { productPath, useShop } from './shop';
import type { Filters, Sort } from '../engine/filters';
import type { Department, Opinion, Product } from '../engine/types';

type Badge = 'pick' | 'best' | null;

function ResultBadge({ badge, tight }: { badge: Badge; tight?: boolean }): React.JSX.Element | null {
  if (!badge) return null;
  return (
    <span
      className={cn(
        'absolute top-0 left-0 z-10 rounded-[4px] px-1.5 py-0.5 text-[12px] leading-4 text-white',
        !tight && 'top-1 left-1',
        badge === 'pick' ? 'bg-[#161d26]' : 'bg-[#d14900]'
      )}
    >
      {badge === 'pick' ? 'Overall Pick' : 'Best Seller'}
    </span>
  );
}

const SPLIT = / - |, | \| | – /;
/** The long titles of the marketplace, broken after the name. */
const parts = (title: string): [string, string] => {
  const found = SPLIT.exec(title);
  if (!found || found.index < 18) return [title, ''];
  return [title.slice(0, found.index), title.slice(found.index + found[0].length)];
};

function Result({
  product,
  badge,
  wide
}: {
  product: Product;
  badge: Badge;
  wide: boolean;
}): React.JSX.Element {
  const now = useNow(5 * MINUTE);
  const price = priceOf(product, now);
  const prime = usePrime().active;
  const gone = stockOf(product, now).left === 0;
  const [name, rest] = wide ? parts(product.title) : [product.title, ''];
  return (
    <article
      className={cn(
        'flex overflow-hidden rounded-[4px] border border-[#f0f0f0] bg-white',
        wide ? 'min-h-[300px]' : 'min-h-[230px]'
      )}
    >
      <Go
        to={productPath(product.id)}
        plain
        label={product.title}
        className={cn('relative shrink-0 bg-[#f7f7f7]', wide ? 'w-[244px]' : 'w-[38%] max-w-[190px]')}
      >
        <ResultBadge badge={badge} />
        <Picture product={product} className='size-full' />
      </Go>
      <div className={cn('min-w-0 flex-1', wide ? 'p-3' : 'px-2.5 py-2')}>
        {product.origin === 'invented' || product.seller === 'Amazon.com' ? null : (
          <p className='truncate text-[12px] leading-4 text-[#565959]'>Sold by {product.seller}</p>
        )}
        <h2>
          <Go
            to={productPath(product.id)}
            plain
            className={cn(
              'hover:text-[#c45500]',
              wide ? 'line-clamp-2 text-[18px] leading-6' : 'line-clamp-4 text-[14px] leading-[19px]'
            )}
          >
            {name}
          </Go>
        </h2>
        {rest && <p className='line-clamp-1 text-[14px] leading-5 text-[#565959]'>{rest}</p>}
        <div className='mt-1'>
          <RatingLine product={product} />
        </div>
        {price.deal && !gone && (
          <p className='mt-1'>
            <DealBadge price={price} />
          </p>
        )}
        {!gone && (
          <div className='mt-1 mb-1'>
            <PriceLine price={price} size={wide ? 'm' : 's'} member={prime} />
          </div>
        )}
        <DeliveryText product={product} />
        <StockText product={product} />
        <AddButton product={product} className={cn('mt-2', wide ? 'w-[242px]' : 'w-full max-w-[242px]')} />
        {price.scalped && (
          <p className='mt-1 text-[12px] leading-4 text-[#565959]'>
            Sold by third-party sellers above the usual price while stock is short
          </p>
        )}
      </div>
    </article>
  );
}

const well = (opinion?: Opinion): boolean => !!opinion && opinion.count >= 5 && opinion.stars >= 4.3;

/** What most customers here have bought and rated. */
const bestSeller = (products: Product[]): Product | undefined => {
  const [first] = sorted(products, 'sales', 0);
  return first && (opinionOf(first.id)?.count ?? 0) >= 12 ? first : undefined;
};

export function Search(): React.JSX.Element {
  const { params, wide, go, layout } = useShop();
  const query = params.get('k')?.trim() ?? '';
  const found = params.get('i');
  const dept = DEPARTMENTS.find((name) => name === found) as Department | undefined;
  const now = useNow(5 * MINUTE);
  const address = useAddress();
  const prime = usePrime().active;
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<Sort>('featured');
  const [shown, setShown] = useState(16);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Results, ratings and drawings arrive while the page is open.
  shelves.use((s) => s.searches);
  shelves.use((s) => s.opinions);
  const { products, related, complete } = query
    ? resultsFor(query)
    : {
        products: allProducts().filter((p) => p.origin === 'real' || p.dept === dept),
        related: [],
        complete: true
      };

  useEffect(() => {
    setFilters(NO_FILTERS);
    setSort('featured');
    setShown(16);
    setProblem(null);
  }, [query, dept]);

  const load = (): void => {
    if (!query || complete) return;
    setBusy(true);
    setProblem(null);
    stockUp(query, dept)
      .catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
        setProblem(error.message);
      })
      .finally(() => setBusy(false));
  };
  useEffect(load, [query, dept, complete]);

  const all = useMemo(() => (dept ? products.filter((p) => p.dept === dept) : products), [products, dept]);
  const list = useMemo(
    () => sorted(narrow(all, filters, { at: clock.now(), address, prime }), sort, clock.now()),
    [all, filters, sort, address, prime]
  );
  const page = list.slice(0, shown);
  useDrawings(page);
  useEffect(() => {
    if (complete) void rateUnrated(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page of results
  }, [complete, query, dept, shown]);
  const best = useMemo(() => bestSeller(all)?.id, [all]);
  const pick = useMemo(
    () => all.find((p) => p.id !== best && p.fulfilled && well(opinionOf(p.id)))?.id,
    [all, best]
  );
  const count = filterCount(filters);
  const side = (
    <FilterList
      all={all}
      filters={filters}
      onChange={setFilters}
      related={related}
      query={query}
      dept={dept}
      at={now - (now % (5 * MINUTE))}
    />
  );

  const sorter = (
    <Select
      label='Sort by:'
      value={sort}
      onChange={(event) => setSort(event.target.value as Sort)}
      className='max-w-[230px] shrink-0 !h-[26px] !text-[12px]'
    >
      {Object.entries(SORTS).map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </Select>
  );
  return (
    <div className='min-h-full bg-white'>
      <div className='flex min-h-[42px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#d5d9d9] px-4 py-1.5 shadow-[0_1px_3px_rgba(15,17,17,.12)]'>
        <p className='min-w-0 flex-1 truncate'>
          {/* The number is only known once everybody has been asked. */}
          {busy
            ? `Results ${query ? 'for' : 'in'} `
            : list.length > 0 &&
              `${list.length > page.length ? `1-${page.length} of ` : ''}${list.length} ${list.length === 1 ? 'result' : 'results'} ${query ? 'for' : 'in'} `}
          <b className='text-[#c45500]'>{query ? `“${query}”` : (dept ?? 'All Departments')}</b>
        </p>
        {wide && sorter}
      </div>
      {!wide && (
        <div
          className={cn(
            'flex items-center gap-2 overflow-x-auto border-b border-[#e7e9e9] px-3 py-2',
            css.row
          )}
        >
          <button
            type='button'
            onClick={() => setOpen(true)}
            className='flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#888c8c] px-3 text-[#2162a1]'
          >
            <SlidersHorizontal size={15} /> Filters{count > 0 && ` (${count})`}
          </button>
          {sorter}
          {(
            [
              ['Prime', !!filters.prime, { prime: !filters.prime }],
              ['Get It by Tomorrow', filters.within === 1, { within: filters.within === 1 ? undefined : 1 }],
              ['Today’s Deals', !!filters.deals, { deals: !filters.deals }],
              ['4 Stars & Up', filters.stars === 4, { stars: filters.stars ? 0 : 4 }]
            ] as [string, boolean, Partial<Filters>][]
          ).map(([label, on, patch]) => (
            <button
              key={label}
              type='button'
              aria-pressed={on}
              onClick={() => setFilters({ ...filters, ...patch })}
              className={cn(
                'h-8 shrink-0 rounded-lg border px-3',
                on ? 'border-[#2162a1] bg-[#edf8ff] font-bold' : 'border-[#888c8c]'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className={cn('flex', wide && 'gap-5 px-5 pt-5')}>
        {wide && <aside className='w-[230px] shrink-0'>{side}</aside>}
        <div className={cn('min-w-0 flex-1 pb-10', !wide && 'px-2 pt-2')}>
          {(list.length > 0 || busy) && (
            <div className={cn(!wide && 'px-1')}>
              <h1 className='text-[20px] leading-7 font-bold'>Results</h1>
              {wide && <p className='text-[#565959]'>Check each product page for other buying options.</p>}
            </div>
          )}
          <div className='mt-1 space-y-2'>
            {page.map((product) => (
              <Result
                key={product.id}
                product={product}
                wide={wide}
                badge={product.id === best ? 'best' : product.id === pick ? 'pick' : null}
              />
            ))}
          </div>
          {busy && (
            <div className='mt-2 space-y-2' aria-live='polite'>
              <p className='flex items-center gap-2 px-1 py-2 text-[#565959]'>
                <Spinner size={16} color='#ff9900' /> Looking through more sellers…
              </p>
              {[0, 1, 2].slice(0, page.length ? 1 : 3).map((i) => (
                <div key={i} className={cn('h-[230px] rounded-[4px]', css.shimmer)} />
              ))}
            </div>
          )}
          {!busy && list.length > shown && (
            <div className='py-5 text-center'>
              <Button tone='white' onClick={() => setShown(shown + 16)}>
                Show more results
              </Button>
            </div>
          )}
          {!busy && problem && (
            <Note
              className='mt-3'
              tone='info'
              title={
                list.length ? 'These are the results we have right now' : 'We couldn’t look this up right now'
              }
            >
              <p>{problem}</p>
              {brainAvailable('live') && (
                <Button tone='white' small className='mt-2' onClick={load}>
                  Try again
                </Button>
              )}
            </Note>
          )}
          {!busy && !list.length && !problem && (
            <div className='px-2 py-6'>
              <p className='text-[18px] leading-6'>
                No results for <b>{query || dept}</b>
                {count > 0 && ' with these filters'}.
              </p>
              {count > 0 ? (
                <Button tone='white' className='mt-3' onClick={() => setFilters(NO_FILTERS)}>
                  Clear all filters
                </Button>
              ) : (
                <p className='mt-1 text-[#565959]'>Try checking your spelling or use more general terms</p>
              )}
            </div>
          )}
          {related.length > 0 && !busy && (
            <section className='mt-6 px-1'>
              <h2 className='mb-2 text-[20px] leading-7 font-bold'>Related searches</h2>
              <div className='grid grid-cols-1 gap-2 @2xl:grid-cols-2'>
                {related.map((text) => (
                  <button
                    key={text}
                    type='button'
                    onClick={() => go(`/s?k=${encodeURIComponent(text)}`)}
                    className='rounded-lg border border-[#d5d9d9] px-4 py-2.5 text-left hover:bg-[#f7fafa]'
                  >
                    {text}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
      <Dialog
        open={open && !wide}
        onClose={() => setOpen(false)}
        label='Filters'
        placement={layout === 'app' ? 'sheet' : 'right'}
        className={cn(
          css.root,
          '@container flex flex-col',
          layout === 'app' ? 'max-h-[88cqh] w-full rounded-t-xl' : 'h-full w-[min(340px,92cqw)]'
        )}
      >
        <div className='flex items-center justify-between border-b border-[#d5d9d9] px-4 py-3'>
          <b className='text-[16px]'>Filters</b>
          <button
            type='button'
            aria-label='Close filters'
            onClick={() => setOpen(false)}
            className='grid size-8 place-items-center'
          >
            <X size={20} />
          </button>
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto p-4'>{side}</div>
        <div className='flex gap-3 border-t border-[#d5d9d9] p-3'>
          <Button tone='white' className='flex-1' disabled={!count} onClick={() => setFilters(NO_FILTERS)}>
            Clear filters{count > 0 && ` (${count})`}
          </Button>
          <Button className='flex-1' onClick={() => setOpen(false)}>
            Show {list.length} results
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
