import { useMemo, useState } from 'react';
import cn from 'clsx';
import { HOUR, useNow } from '@/kernel/clock';
import { useAddress } from '../engine/cart';
import { narrow, NO_FILTERS } from '../engine/filters';
import { priceOf } from '../engine/pricing';
import { usePrime } from '../engine/prime';
import { allProducts, opinionOf } from '../engine/products';
import { deals } from '../engine/recommend';
import { saleAt } from '../engine/sales';
import { DEPARTMENTS } from '../engine/types';
import { shelves } from '../engine/state';
import css from './amazon.module.css';
import { Button, Go, Page, PageTitle, useDrawings } from './kit';
import { Tile } from './pieces';
import { useShop } from './shop';
import type { Product } from '../engine/types';

function Grid({ products, sale }: { products: Product[]; sale?: boolean }): React.JSX.Element {
  const [shown, setShown] = useState(20);
  const page = products.slice(0, shown);
  useDrawings(page);
  return (
    <>
      <div className='grid grid-cols-2 gap-x-3 gap-y-6 @2xl:grid-cols-3 @3xl:gap-x-5 @5xl:grid-cols-5'>
        {page.map((product) => (
          <Tile key={product.id} product={product} deals={sale} />
        ))}
      </div>
      {products.length > shown && (
        <div className='py-6 text-center'>
          <Button tone='white' onClick={() => setShown(shown + 20)}>
            View more
          </Button>
        </div>
      )}
    </>
  );
}

const CHIPS = [
  ['all', 'For you'],
  ['deep', '30% off or more'],
  ['cheap', 'Under $50'],
  ...DEPARTMENTS.slice(0, 7).map((name): [string, string] => [name, name])
];

export function Deals(): React.JSX.Element {
  const now = useNow(HOUR);
  const [chip, setChip] = useState('all');
  const sale = saleAt(now);
  shelves.use((s) => s.products);
  const list = useMemo(() => {
    const all = deals(now);
    if (chip === 'all') return all;
    if (chip === 'deep') return all.filter((p) => (priceOf(p, now).off ?? 0) >= 30);
    if (chip === 'cheap') return all.filter((p) => priceOf(p, now).cents < 50_00);
    return all.filter((p) => p.dept === chip);
  }, [chip, now]);
  return (
    <div className='bg-white'>
      <div className='bg-gradient-to-r from-[#cc0c39] to-[#ff6200] px-4 py-6 text-white @3xl:px-8'>
        <h1 className={cn(css.display, 'text-[30px] leading-9')}>{sale.name}</h1>
        <p>
          {sale.prime ? 'Prices for Prime members, on the days of the event' : 'New reductions every day'}
        </p>
      </div>
      <div
        className={cn(
          'sticky top-0 z-10 flex gap-2 overflow-x-auto border-b border-[#e7e9e9] bg-white px-4 py-2 @3xl:px-8',
          css.row
        )}
      >
        {CHIPS.map(([id, label]) => (
          <button
            key={id}
            type='button'
            aria-pressed={chip === id}
            onClick={() => setChip(id)}
            className={cn(
              'h-8 shrink-0 rounded-lg border px-3 text-[14px]',
              chip === id ? 'border-[#0f1111] bg-[#0f1111] text-white' : 'border-[#888c8c]'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <Page width='max-w-[1400px]'>
        {list.length ? (
          <Grid key={chip} products={list} sale />
        ) : (
          <p className='py-10 text-center text-[#565959]'>
            No deals here today. <Go to='/deals'>See everything that is reduced</Go>
          </p>
        )}
      </Page>
    </div>
  );
}

export function SameDay(): React.JSX.Element {
  const now = useNow(HOUR);
  const address = useAddress();
  const prime = usePrime().active;
  const soon = useMemo(
    () => narrow(allProducts(), { ...NO_FILTERS, within: 1, inStock: true }, { at: now, address, prime }),
    [now, address, prime]
  );
  return (
    <Page width='max-w-[1400px]'>
      <PageTitle>Today or tomorrow</PageTitle>
      <p className='mb-4 text-[#565959]'>
        What can be at your door {address ? `in ${address.city} ` : ''}by tomorrow night.
      </p>
      {soon.length ? (
        <Grid products={soon} />
      ) : (
        <p className='py-8 text-[#565959]'>Nothing arrives that fast at your address right now.</p>
      )}
    </Page>
  );
}

export function BestSellers(): React.JSX.Element {
  shelves.use((s) => s.opinions);
  const [dept, setDept] = useState<string>('Computers');
  const list = allProducts()
    .filter((product) => product.dept === dept)
    .sort(
      (a, b) =>
        (opinionOf(b.id)?.monthly ?? 0) - (opinionOf(a.id)?.monthly ?? 0) ||
        (opinionOf(b.id)?.count ?? 0) - (opinionOf(a.id)?.count ?? 0) ||
        a.cents - b.cents
    );
  const depts = DEPARTMENTS.filter((name) => allProducts().some((product) => product.dept === name));
  return (
    <Page width='max-w-[1400px]'>
      <PageTitle>Amazon Best Sellers</PageTitle>
      <p className='mb-3 text-[#565959]'>
        Our most popular products in {dept}, from what was bought in the past month.
      </p>
      <div className={cn('mb-5 flex gap-2 overflow-x-auto', css.row)}>
        {depts.map((name) => (
          <button
            key={name}
            type='button'
            aria-pressed={dept === name}
            onClick={() => setDept(name)}
            className={cn(
              'h-8 shrink-0 rounded-lg border px-3',
              dept === name ? 'border-[#0f1111] bg-[#0f1111] text-white' : 'border-[#888c8c]'
            )}
          >
            {name}
          </button>
        ))}
      </div>
      <Grid key={dept} products={list} />
    </Page>
  );
}

/** Pages Amazon has and this shop has not. */
export const Missing = (): React.JSX.Element => {
  const { go } = useShop();
  return (
    <Page>
      <h1 className='text-[24px] leading-8'>Looking for something?</h1>
      <p className='my-3'>We’re sorry. The Web address you entered is not a functioning page on our site.</p>
      <Button onClick={() => go('/')}>Go to Amazon’s Home Page</Button>
    </Page>
  );
};
