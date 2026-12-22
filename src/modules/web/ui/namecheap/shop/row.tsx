import cn from 'clsx';
import { Check, Heart, ShoppingCart } from 'lucide-react';
import { usd } from '@/world/money';
import { addToCart, favour, namecheap, priceFor, removeFromCart } from '../engine/state';
import { Button, focus, PANEL } from '../kit';
import { offerPath } from '../market/offers';
import type { ReactNode } from 'react';
import type { DomainQuote } from '@/contracts/web';
import type { Go } from './frame';

/** One name in a list of results: free, for sale, owned by somebody, or the player's. */
export function NameRow({
  name,
  quote,
  first,
  go
}: {
  name: string;
  /** Undefined while the registry is asked, null when it did not answer. */
  quote: DomainQuote | null | undefined;
  /** The name that was typed: larger, on its own ground. */
  first?: boolean;
  go: Go;
}): React.JSX.Element {
  const { cart, favourites } = namecheap.use((s) => ({ cart: s.cart, favourites: s.favourites }));
  const inCart = cart.some((item) => item.name === name);
  const liked = !!favourites?.includes(name);
  const mine = quote?.reason?.includes('own');
  const label = quote?.sale?.priceCents;
  const buy = quote && (
    <Button
      look={inCart ? 'grey' : 'orange'}
      className={cn('h-10', !label && 'w-36')}
      aria-pressed={inCart}
      onClick={() => (inCart ? removeFromCart(name) : addToCart(quote))}
    >
      {inCart ? (
        <>
          <Check size={15} /> In cart
        </>
      ) : (
        'Add to cart'
      )}
    </Button>
  );
  return (
    <li
      className={cn(
        'flex min-h-18 flex-wrap items-center gap-x-5 gap-y-2 border-b border-(--hair) py-3 pr-4 pl-1',
        first && 'rounded border-0 bg-(--teal-soft) py-5'
      )}
    >
      <div className='flex min-w-0 flex-1 basis-44 items-center'>
        <button
          type='button'
          aria-label={`${liked ? 'Remove' : 'Add'} ${name} ${liked ? 'from' : 'to'} favorites`}
          aria-pressed={liked}
          onClick={() => favour(name)}
          className={cn(
            focus,
            'grid size-10 shrink-0 place-items-center rounded-full',
            liked ? 'text-(--red)' : 'text-(--faint) hover:text-(--muted)'
          )}
        >
          <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
        </button>
        <div className='min-w-0'>
          <p
            className={cn(
              'truncate',
              first ? 'text-xl font-bold' : 'text-lg',
              quote && !quote.available && !label ? 'text-(--muted)' : 'text-(--strong)'
            )}
          >
            {name}
          </p>
          {quote && !quote.available && (
            <p className='text-[13px] text-(--muted)'>
              {quote.reason}
              {quote.sale && `, for sale at ${quote.sale.market}`}
            </p>
          )}
          {quote?.available && quote.minYears > 1 && (
            <p className='text-[13px] text-(--muted)'>Minimum registration: {quote.minYears} years</p>
          )}
          {quote?.available && quote.premium && (
            <span className='mt-1 inline-block rounded-sm bg-[#ffc423] px-1.5 text-[11px] font-bold text-(--strong)'>
              PREMIUM
            </span>
          )}
        </div>
      </div>
      <div className='ml-auto flex flex-wrap items-center justify-end gap-x-5 gap-y-2 pl-3'>
        {quote === undefined ? (
          <span className='h-9 w-40 animate-pulse rounded bg-(--hair)' />
        ) : quote?.available ? (
          <>
            <p className='text-right'>
              <span className='text-lg font-bold text-(--strong)'>{usd(quote.priceCents)}</span>
              <span className='text-[13px] text-(--muted)'>/yr</span>
              <span className='block text-[13px] text-(--muted)'>Retail {usd(quote.renewalCents)}/yr</span>
            </p>
            {buy}
          </>
        ) : quote?.taken ? (
          <>
            {label && <p className='text-lg font-bold text-(--strong)'>{usd(label)}</p>}
            <span className='flex gap-2'>
              <Button
                look={label ? 'grey' : 'orange'}
                className={cn('h-10', !label && 'w-36')}
                onClick={() => go(offerPath(name))}
              >
                Make offer
              </Button>
              {label && buy}
            </span>
          </>
        ) : mine ? (
          <Button className='h-10' onClick={() => go(`${PANEL}/Domains/DomainControlPanel/${name}/domain`)}>
            Manage
          </Button>
        ) : (
          <span className='text-xs font-bold text-(--muted) uppercase'>
            {quote && !quote.unknown ? 'On its way' : 'No answer'}
          </span>
        )}
      </div>
    </li>
  );
}

/** What is in the cart, always at hand under a list of names. */
export function CartBar({ go, extra }: { go: Go; extra?: ReactNode }): React.JSX.Element | null {
  const { cart } = namecheap.use((s) => ({ cart: s.cart }));
  if (!cart.length && !extra) return null;
  return (
    <div className='sticky bottom-3 mt-6 flex items-center gap-4 rounded bg-(--strong) px-4 py-3 text-white shadow-xl'>
      <ShoppingCart size={18} />
      <span className='min-w-0 flex-1'>
        {cart.length} {cart.length === 1 ? 'item' : 'items'}
        <b className='ml-3'>{usd(cart.reduce((sum, item) => sum + priceFor(item), 0))}</b>
      </span>
      {extra}
      <Button look='orange' disabled={!cart.length} onClick={() => go('/shoppingcart/')}>
        Checkout
      </Button>
    </div>
  );
}
