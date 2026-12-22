import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { counted, priceRanges } from '../engine/filters';
import { priceOf } from '../engine/pricing';
import { DEPARTMENTS } from '../engine/types';
import { Check, Go, Stars } from './kit';
import { searchPath, useShop } from './shop';
import type { ReactNode } from 'react';
import type { Cents, Ms } from '@/contracts/common';
import type { Filters } from '../engine/filters';
import type { Product } from '../engine/types';

const dollars = (cents: Cents): string => `$${Math.round(cents / 100).toLocaleString('en-US')}`;

function Group({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className='mb-4'>
      <h3 className='mb-1 font-bold'>{title}</h3>
      {children}
    </section>
  );
}

function More({ items, show = 6 }: { items: ReactNode[]; show?: number }): React.JSX.Element {
  const [all, setAll] = useState(false);
  return (
    <>
      {items.slice(0, all ? undefined : show)}
      {items.length > show && (
        <button
          type='button'
          onClick={() => setAll(!all)}
          className='mt-0.5 flex items-center gap-1 text-[#2162a1]'
        >
          {all ? <ChevronUp size={15} color='#0f1111' /> : <ChevronDown size={15} color='#0f1111' />} See{' '}
          {all ? 'less' : 'more'}
        </button>
      )}
    </>
  );
}

/** Two handles on one line. Prices are spread logarithmically, like the real one feels. */
function PriceSlider({
  least,
  most,
  from,
  to,
  onChange
}: {
  least: Cents;
  most: Cents;
  from?: Cents;
  to?: Cents;
  onChange: (from?: Cents, to?: Cents) => void;
}): React.JSX.Element {
  const [moving, setMoving] = useState<[number, number] | null>(null);
  const span = Math.log(most / least) || 1;
  const place = (cents: Cents): number => (Math.log(cents / least) / span) * 100;
  const cents = (at: number): Cents => Math.round((least * Math.exp((at / 100) * span)) / 100) * 100;
  const [a, b] = moving ?? [from ? place(from) : 0, to ? place(to) : 100];
  const done = (): void => {
    if (!moving) return;
    onChange(moving[0] > 0.5 ? cents(moving[0]) : undefined, moving[1] < 99.5 ? cents(moving[1]) : undefined);
    setMoving(null);
  };
  const handle =
    'pointer-events-none absolute inset-x-0 top-0 h-7 w-full appearance-none bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[7px] [&::-moz-range-thumb]:border-[#2162a1] [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-7 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[8px] [&::-webkit-slider-thumb]:border-[#2162a1] [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_1px_6px_rgba(15,17,17,.4)]';
  return (
    <div className='mb-3'>
      <b>
        {dollars(moving ? cents(a) : (from ?? least))} – {dollars(moving ? cents(b) : (to ?? most))}
        {!to && !moving && '+'}
      </b>
      <div className='relative mt-2 h-7'>
        <span className='absolute top-3 right-2 left-2 h-1 rounded bg-[#d5d9d9]' />
        <span className='absolute top-3 h-1 bg-[#2162a1]' style={{ left: `${a}%`, right: `${100 - b}%` }} />
        {([0, 1] as const).map((side) => (
          <input
            key={side}
            type='range'
            aria-label={side ? 'Maximum price' : 'Minimum price'}
            aria-valuetext={dollars(cents(side ? b : a))}
            min={0}
            max={100}
            step={0.5}
            value={side ? b : a}
            onChange={(event) => {
              const value = Number(event.target.value);
              setMoving(side ? [a, Math.max(value, a + 3)] : [Math.min(value, b - 3), b]);
            }}
            onPointerUp={done}
            onKeyUp={done}
            onBlur={done}
            className={handle}
          />
        ))}
      </div>
    </div>
  );
}

export function FilterList({
  all,
  filters,
  onChange,
  related,
  query,
  dept,
  at
}: {
  /** Before any filter. */
  all: Product[];
  filters: Filters;
  onChange: (filters: Filters) => void;
  related: string[];
  query: string;
  dept?: string;
  at: Ms;
}): React.JSX.Element {
  const { go } = useShop();
  const found = useMemo(
    () => ({
      brands: counted(
        all.map(({ brand }) => brand),
        14
      ),
      tags: counted(
        all.flatMap(({ tags }) => tags ?? []),
        16
      ).filter((tag) => all.some((p) => !p.tags?.includes(tag))),
      depts: counted(
        all.map((p) => p.dept),
        6
      ),
      prices: all.map((product) => priceOf(product, at).cents)
    }),
    [all, at]
  );
  const ranges = priceRanges(found.prices);
  const flip = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
  const least = Math.max(100, Math.floor(Math.min(...found.prices) / 100) * 100);
  const most = Math.max(least + 100, Math.ceil(Math.max(...found.prices) / 100) * 100);
  return (
    <div className='text-[14px] leading-6'>
      {related.length > 0 && (
        <Group title='Popular Shopping Ideas'>
          <More
            show={4}
            items={related.map((text) => (
              <Go
                key={text}
                to={searchPath(text)}
                plain
                className='block truncate first-letter:uppercase hover:text-[#c45500]'
              >
                {text}
              </Go>
            ))}
          />
        </Group>
      )}
      <Group title='Department'>
        {(dept ? [dept] : query ? found.depts : [...DEPARTMENTS]).map((name) => (
          <button
            key={name}
            type='button'
            onClick={() =>
              go(query ? searchPath(query, dept ? {} : { i: name }) : `/s?i=${encodeURIComponent(name)}`)
            }
            className={cn('block text-left hover:text-[#c45500]', dept === name && 'font-bold')}
          >
            {dept === name && query ? `‹ ${name}` : name}
          </button>
        ))}
      </Group>
      <Group title='Eligible for Free Shipping'>
        <Check checked={!!filters.prime} onChange={(prime) => onChange({ ...filters, prime })}>
          Free Shipping by Amazon
        </Check>
      </Group>
      <Group title='Delivery Day'>
        {['Get It Today', 'Get It by Tomorrow'].map((label, days) => (
          <Check
            key={label}
            checked={filters.within === days}
            onChange={(on) => onChange({ ...filters, within: on ? days : undefined })}
          >
            {label}
          </Check>
        ))}
      </Group>
      {all.length > 1 && (
        <Group title='Price'>
          <PriceSlider
            least={least}
            most={most}
            from={filters.from}
            to={filters.to}
            onChange={(from, to) => onChange({ ...filters, from, to })}
          />
          {ranges.map(([from, to]) => {
            const on = filters.from === from && filters.to === to;
            return (
              <button
                key={`${from}-${to}`}
                type='button'
                onClick={() => onChange({ ...filters, from: on ? undefined : from, to: on ? undefined : to })}
                className={cn('block hover:text-[#c45500]', on && 'font-bold')}
              >
                {from === undefined
                  ? `Up to ${dollars(to ?? 0)}`
                  : to === undefined
                    ? `${dollars(from)} & above`
                    : `${dollars(from)} to ${dollars(to)}`}
              </button>
            );
          })}
        </Group>
      )}
      <Group title='Deals & Discounts'>
        <Check checked={!!filters.deals} onChange={(on) => onChange({ ...filters, deals: on })}>
          Today’s Deals
        </Check>
      </Group>
      {found.brands.length > 1 && (
        <Group title='Brands'>
          <More
            items={found.brands.map((brand) => (
              <Check
                key={brand}
                checked={filters.brands.includes(brand)}
                onChange={() => onChange({ ...filters, brands: flip(filters.brands, brand) })}
              >
                {brand}
              </Check>
            ))}
          />
        </Group>
      )}
      <Group title='Customer Review'>
        <button
          type='button'
          aria-pressed={filters.stars === 4}
          onClick={() => onChange({ ...filters, stars: filters.stars ? 0 : 4 })}
          className={cn('flex items-center gap-1', filters.stars === 4 && 'font-bold')}
        >
          <Stars value={4} size={16} /> & Up
        </button>
      </Group>
      {found.tags.length > 0 && (
        <Group title='Features'>
          <More
            items={found.tags.map((tag) => (
              <Check
                key={tag}
                checked={filters.tags.includes(tag)}
                onChange={() => onChange({ ...filters, tags: flip(filters.tags, tag) })}
              >
                {tag}
              </Check>
            ))}
          />
        </Group>
      )}
      <Group title='Condition'>
        {(['New', 'Renewed'] as const).map((label, i) => (
          <button
            key={label}
            type='button'
            onClick={() => onChange({ ...filters, renewed: filters.renewed === !!i ? undefined : !!i })}
            className={cn('block hover:text-[#c45500]', filters.renewed === !!i && 'font-bold')}
          >
            {label}
          </button>
        ))}
      </Group>
      <Group title='Availability'>
        <Check checked={!!filters.inStock} onChange={(inStock) => onChange({ ...filters, inStock })}>
          Exclude Out of Stock
        </Check>
      </Group>
    </div>
  );
}
