import { useMemo, useRef } from 'react';
import cn from 'clsx';
import { ChevronLeft, ChevronRight, Heart, Plus } from 'lucide-react';
import { useNow, MINUTE } from '@/kernel/clock';
import { toast } from '@/os/api';
import { dayText, localDate, localText } from '../../shared/zone';
import { addToCart, useAddress } from '../engine/cart';
import { isListed, toggleListed } from '../engine/lists';
import { priceOf, stockOf } from '../engine/pricing';
import { usePrime } from '../engine/prime';
import { shortTitle, useOpinion } from '../engine/products';
import { promiseFor } from '../engine/quote';
import { amazon } from '../engine/state';
import css from './amazon.module.css';
import { Button, DealBadge, Go, Picture, PriceLine, RatingLine, Title, useDrawings } from './kit';
import { PrimeMark } from './logos';
import { productPath, useShop } from './shop';
import type { ReactNode } from 'react';
import type { Ms } from '@/contracts/common';
import type { DeliveryOption } from '../engine/shipping';
import type { Product } from '../engine/types';

const beforeChristmas = (at: Ms, now: Ms): boolean => {
  const today = localDate(now);
  const day = localDate(at);
  return today.month === 12 && today.day <= 24 && day.month === 12 && day.day <= 24;
};

/** 'Tomorrow, Dec 23', with the hours when it comes today or overnight. */
export function whenText(option: DeliveryOption, now: Ms): string {
  const hour = (at: Ms): string => localText(at, { hour: 'numeric' });
  if (option.speed === 'overnight')
    return `Overnight ${hour(option.promise[0])} - ${hour(option.promise[1])}`;
  if (option.speed === 'same_day') return `Today ${hour(option.promise[0])} - ${hour(option.promise[1])}`;
  return dayText(option.promise[1], now);
}

/** What the shop says about delivery next to a price. */
export function DeliveryText({
  product,
  short
}: {
  product: Product;
  short?: boolean;
}): React.JSX.Element | null {
  const now = useNow(MINUTE);
  const address = useAddress();
  const prime = usePrime().active;
  const at = now - (now % (10 * MINUTE));
  const {
    free,
    usual: best,
    fastest,
    member
  } = useMemo(() => promiseFor(product, address, { at, prime }), [product, address, at, prime]);
  if (stockOf(product, at).left === 0) return null;
  const christmas = beforeChristmas((member ?? best).promise[1], now);
  if (short)
    return (
      <span className='text-[13px] leading-[18px]'>
        {prime && best.prime && <PrimeMark className='mr-1 inline-block h-[15px] align-[-3px]' />}
        {free ? '' : `$${(best.cents / 100).toFixed(2)} delivery `}
        {free && !(prime && best.prime) && 'FREE delivery '}
        <b className={cn(prime && best.prime && 'font-normal')}>{whenText(best, now)}</b>
        {prime && best.prime && <span className='text-[#565959]'> Free</span>}
      </span>
    );
  return (
    <div className='text-[14px] leading-5'>
      {prime && best.prime ? (
        <>
          <PrimeMark className='mr-1.5 inline-block h-[17px] align-[-4px]' />
          FREE delivery <b>{whenText(best, now)}</b>
        </>
      ) : (
        <>
          {member && (
            <p>
              <Go to='/prime' className='!text-[#0064f9] underline'>
                Join Prime
              </Go>{' '}
              to get FREE delivery <b>{whenText(member, now)}</b>
            </p>
          )}
          <p>
            {member ? 'Or Non-members get ' : ''}
            {best.cents === 0 ? 'FREE delivery' : `$${(best.cents / 100).toFixed(2)} delivery`}{' '}
            <b>{whenText(best, now)}</b>
          </p>
          {!member && fastest.cents > 0 && fastest.promise[1] < best.promise[1] && (
            <p>
              Or fastest delivery <b>{whenText(fastest, now)}</b>
            </p>
          )}
        </>
      )}
      {christmas && <p className='font-bold text-[#0b7b3c]'>Arrives before Christmas</p>}
    </div>
  );
}

export function StockText({
  product,
  className
}: {
  product: Product;
  className?: string;
}): React.JSX.Element | null {
  const now = useNow(MINUTE);
  const { left, backAt } = stockOf(product, now);
  if (left > 20) return null;
  return (
    <p className={cn('text-[13px] leading-[18px] text-[#b12704]', className)}>
      {left > 0
        ? `Only ${left} left in stock${left < 6 ? ' - order soon.' : ' (more on the way).'}`
        : `Currently unavailable.${backAt ? ` Expected back ${dayText(backAt, now)}.` : ''}`}
    </p>
  );
}

/** Puts one in the cart from a list. Things with options are chosen on their own page. */
export function AddButton({
  product,
  round,
  className
}: {
  product: Product;
  round?: boolean;
  className?: string;
}): React.JSX.Element {
  const { go } = useShop();
  const inCart = amazon.use(
    (s) => s.cart.find((line) => line.productId === product.id && !line.saved)?.quantity ?? 0
  );
  const now = useNow(MINUTE);
  const gone = stockOf(product, now).left <= inCart;
  const options = (product.options ?? []).length > 0;
  const add = (): void => {
    if (options || gone) return go(productPath(product.id));
    addToCart(product);
    toast('Added to cart', { label: 'View cart', run: () => go('/cart') });
  };
  if (round)
    return (
      <button
        type='button'
        aria-label={`Add ${shortTitle(product.title)} to cart`}
        onClick={add}
        className={cn(
          'grid size-8 place-items-center rounded-full bg-[#ffd814] font-bold shadow-[0_1px_4px_rgba(15,17,17,.2)] hover:bg-[#f7ca00]',
          className
        )}
      >
        {inCart ? inCart : <Plus size={18} />}
      </button>
    );
  return (
    <Button onClick={add} className={cn('px-5', className)}>
      {options || (gone && !inCart) ? 'See options' : inCart ? `${inCart} in cart` : 'Add to cart'}
    </Button>
  );
}

export function HeartButton({
  product,
  className
}: {
  product: Product;
  className?: string;
}): React.JSX.Element {
  const listed = amazon.use((s) => isListed(s.lists, product.id));
  const { go } = useShop();
  return (
    <button
      type='button'
      aria-pressed={listed}
      aria-label={listed ? 'Remove from list' : 'Add to list'}
      onClick={() => {
        const added = toggleListed(product);
        toast(
          added ? 'Added to your list' : 'Removed from your list',
          added ? { label: 'View list', run: () => go('/lists') } : undefined
        );
      }}
      className={cn(
        'grid size-9 place-items-center rounded-full bg-white/90 shadow-[0_1px_4px_rgba(15,17,17,.18)]',
        className
      )}
    >
      <Heart size={18} fill={listed ? '#cc0c39' : 'none'} color={listed ? '#cc0c39' : '#0f1111'} />
    </button>
  );
}

/** A tile of the deals page and of grids. */
export function Tile({ product, deals }: { product: Product; deals?: boolean }): React.JSX.Element {
  const now = useNow(5 * MINUTE);
  const price = priceOf(product, now);
  const prime = usePrime().active;
  return (
    <article className='flex min-w-0 flex-col'>
      <div className='relative'>
        <Go to={productPath(product.id)} plain label={product.title}>
          <Picture product={product} className='aspect-square w-full rounded-[3px]' />
        </Go>
        <AddButton product={product} round className='absolute right-2 bottom-2' />
      </div>
      {deals && price.off ? (
        <p className='mt-2 flex items-center gap-1.5 text-[12px] leading-[14px]'>
          <span className='rounded-[2px] bg-[#cc0c39] px-1.5 py-1 font-bold text-white'>
            {price.off}% off
          </span>
          <b className='truncate text-[#cc0c39]'>{price.deal ?? 'Typical price'}</b>
        </p>
      ) : null}
      <div className='mt-1'>
        <PriceLine price={price} member={prime} />
      </div>
      <Go
        to={productPath(product.id)}
        plain
        className='line-clamp-2 text-[14px] leading-[19px] hover:text-[#c45500]'
      >
        {product.title}
      </Go>
      <RatingLine product={product} short />
      {!deals && <DeliveryText product={product} short />}
    </article>
  );
}

/** A shelf that slides sideways: with the finger, or with arrows where there is a mouse. */
export function Shelf({
  title,
  link,
  products,
  children,
  small,
  className
}: {
  title: ReactNode;
  link?: { label: string; to: string };
  products?: Product[];
  children?: ReactNode;
  small?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const row = useRef<HTMLDivElement>(null);
  useDrawings(products ?? []);
  if (products && !products.length) return null;
  const slide = (direction: number): void =>
    row.current?.scrollBy({ left: direction * row.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <section className={cn('relative', className)}>
      <div className='mb-2.5 flex items-baseline gap-3 px-4 @3xl:px-0'>
        <Title>{title}</Title>
        {link && (
          <Go to={link.to} className='text-[13px]'>
            {link.label}
          </Go>
        )}
      </div>
      <div ref={row} className={cn('flex gap-3 overflow-x-auto scroll-smooth px-4 pb-2 @3xl:px-0', css.row)}>
        {products?.map((product) => (
          <Slide key={product.id} product={product} small={small} />
        ))}
        {children}
      </div>
      {([-1, 1] as const).map((direction) => (
        <button
          key={direction}
          type='button'
          aria-label={direction < 0 ? 'Previous' : 'Next'}
          onClick={() => slide(direction)}
          className={cn(
            'absolute top-1/2 hidden h-[72px] w-11 -translate-y-1/2 place-items-center rounded-lg border border-[#d5d9d9] bg-white/95 shadow-[0_2px_5px_rgba(15,17,17,.15)] hover:bg-[#f7fafa] @3xl:grid',
            direction < 0 ? 'left-0' : 'right-0'
          )}
        >
          {direction < 0 ? <ChevronLeft /> : <ChevronRight />}
        </button>
      ))}
    </section>
  );
}

function Slide({ product, small }: { product: Product; small?: boolean }): React.JSX.Element {
  const opinion = useOpinion(product.id);
  const now = useNow(5 * MINUTE);
  const prime = usePrime().active;
  const price = priceOf(product, now);
  return (
    <article className={cn('shrink-0', small ? 'w-[124px]' : 'w-[158px] @3xl:w-[196px]')}>
      <Go to={productPath(product.id)} plain label={product.title}>
        <Picture product={product} className='aspect-square w-full rounded-[3px]' />
      </Go>
      <Go to={productPath(product.id)} className='mt-1.5 line-clamp-2 text-[13px] leading-[18px]'>
        {product.title}
      </Go>
      {opinion && <RatingLine product={product} />}
      {price.deal && <DealBadge price={price} />}
      <PriceLine price={price} member={prime} />
    </article>
  );
}
