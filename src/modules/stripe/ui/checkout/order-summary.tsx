import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Minus, Plus, X } from 'lucide-react';
import { usd } from '@/world/money';
import { couponByCode } from '../../engine/catalog';
import { adjustSession, sessionTotal, trialOf } from '../../engine/checkout';
import { stripe } from '../../engine/state';
import { couponTerms } from '../dashboard/coupons';
import { AccountMark } from '../dashboard/account-mark';
import { StripeWordmark } from '../kit/card-mark';
import { day } from '../kit/format';
import { A } from '../kit/nav';
import { clock, DAY } from '@/kernel/clock';
import type { Merchant, Session } from '../../engine/types';

const PERIOD: Record<string, string> = {
  day: 'day',
  week: 'week',
  month: 'month',
  year: 'year',
  metered: 'month'
};

export const PoweredBy = ({ dark }: { dark?: boolean }): React.JSX.Element => (
  <p className={cn('flex items-center text-[12px] leading-4', dark ? 'text-white/60' : 'text-[#1a1a1a]/50')}>
    <A to='https://stripe.com/' className='inline-flex items-center gap-1'>
      Powered by <StripeWordmark width={33} color='currentColor' />
    </A>
    <span className={cn('mx-4 h-5 w-px', dark ? 'bg-white/20' : 'bg-black/10')} />
    <A to='https://stripe.com/legal/end-users' className='mr-3'>
      Terms
    </A>
    <A to='https://stripe.com/privacy' className=''>
      Privacy
    </A>
  </p>
);

/** Left half: what is bought, from whom and for how much. */
export function OrderSummary({
  session,
  merchant,
  dark,
  adjustable,
  onBack
}: {
  session: Session;
  merchant: Merchant;
  dark: boolean;
  adjustable?: boolean;
  onBack?: () => void;
}): React.JSX.Element {
  const { prices, products, coupons } = stripe.use((s) => ({
    prices: s.prices,
    products: s.products,
    coupons: s.coupons
  }));
  const [entering, setEntering] = useState(false);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState('');
  const { subtotalCents, discountCents, dueCents } = sessionTotal(session);
  const first = prices[session.items[0]?.priceId];
  const product = products[first?.productId];
  const recurring = session.mode === 'subscription' && first;
  const trial = trialOf(session);
  const coupon = coupons[session.couponId ?? ''];
  const single = session.items.length === 1 && !discountCents && !session.allowPromotionCodes && !adjustable;
  const soft = dark ? 'text-white/65' : 'text-[#1a1a1a]/60';
  const strong = dark ? 'text-white' : 'text-[#1a1a1a]/90';
  const every = recurring
    ? `${first.intervalCount > 1 ? `every ${first.intervalCount} ${PERIOD[first.interval]}s` : PERIOD[first.interval]}`
    : '';

  const apply = (): void => {
    const found = couponByCode(code.trim(), session.live);
    if (!found) return setWrong('This code is invalid.');
    adjustSession(session.id, { couponId: found.id });
    setEntering(false);
    setCode('');
  };
  const stepper = (label: string, icon: React.JSX.Element, by: number): React.JSX.Element => (
    <button
      type='button'
      aria-label={label}
      onClick={() => adjustSession(session.id, { quantity: session.items[0].quantity + by })}
      disabled={session.items[0].quantity + by < 1}
      className={cn(
        'grid size-6 place-items-center rounded disabled:opacity-30',
        dark ? 'bg-white/15' : 'bg-black/8'
      )}
    >
      {icon}
    </button>
  );
  return (
    <div className='flex h-full w-full max-w-[380px] flex-col'>
      <div className='mb-6 flex items-center gap-2 text-[14px] font-medium @3xl/checkout:-ml-7 @3xl/checkout:mb-8'>
        {onBack ? (
          <button
            type='button'
            aria-label='Back'
            onClick={onBack}
            className={cn('grid size-5 place-items-center', soft)}
          >
            <ArrowLeft size={15} />
          </button>
        ) : (
          <span className='hidden w-5 @3xl/checkout:block' />
        )}
        <AccountMark merchant={merchant} size={28} round />
        <span className={strong}>{merchant.name}</span>
        {!session.live && (
          <span className='rounded bg-[#ffde92] px-1 py-0.5 text-[11px] leading-3 font-bold text-[#bb5504]'>
            TEST MODE
          </span>
        )}
      </div>
      <div className='flex flex-col items-center text-center @3xl/checkout:items-start @3xl/checkout:text-left'>
        <p className={cn('text-[16px] leading-6 font-medium', soft)}>
          {trial
            ? `Try ${product?.name ?? merchant.name}`
            : recurring
              ? `Subscribe to ${product?.name ?? merchant.name}`
              : session.items.length > 1
                ? `Pay ${merchant.name}`
                : product?.name}
        </p>
        <p
          className={cn(
            'mt-0.5 flex items-center gap-2 text-[36px] leading-[44px] font-semibold tracking-[-0.01em] tabular-nums',
            strong
          )}
        >
          {trial ? `${trial} days free` : usd(dueCents)}
          {recurring && !trial && (
            <span className={cn('text-left text-[14px] leading-4 font-medium', soft)}>
              {first.intervalCount > 1 ? 'every' : 'per'}
              <br />
              {first.intervalCount > 1
                ? `${first.intervalCount} ${PERIOD[first.interval]}s`
                : PERIOD[first.interval]}
            </span>
          )}
        </p>
        {single && product?.description && (
          <p className={cn('mt-1 text-[14px] leading-5', soft)}>{product.description}</p>
        )}
        {trial > 0 && recurring && (
          <p className={cn('text-[14px] leading-5 font-medium', soft)}>
            Then {usd(subtotalCents - discountCents)} per {every} starting{' '}
            {day(clock.now() + trial * DAY, true)}
          </p>
        )}
        {first?.interval === 'metered' && (
          <p className={cn('text-[14px] leading-5', soft)}>Price varies: billed for what you use</p>
        )}
      </div>
      {single ? (
        <div className='mt-7 flex justify-center @3xl/checkout:justify-start'>
          {product?.imageUrl && (
            <img
              src={product.imageUrl}
              alt={product.name}
              className='size-[120px] rounded-md object-cover @3xl/checkout:size-[300px]'
            />
          )}
        </div>
      ) : (
        <div className='mt-7 text-[14px] leading-5'>
          {session.items.map((item) => {
            const price = prices[item.priceId];
            const p = products[price?.productId];
            return (
              price && (
                <div key={item.priceId} className='mb-4 flex gap-4'>
                  {p?.imageUrl && (
                    <img src={p.imageUrl} alt='' className='size-[42px] rounded object-cover' />
                  )}
                  <div className='min-w-0 flex-1'>
                    <p className={cn('font-medium', strong)}>{p?.name}</p>
                    {p?.description && (
                      <p className={cn('line-clamp-2 text-[12px] leading-4', soft)}>{p.description}</p>
                    )}
                    {adjustable ? (
                      <span className={cn('mt-1.5 inline-flex items-center gap-2 text-[13px]', strong)}>
                        {stepper('Decrease quantity', <Minus size={12} />, -1)}
                        <span className='w-5 text-center tabular-nums'>{item.quantity}</span>
                        {stepper('Increase quantity', <Plus size={12} />, 1)}
                      </span>
                    ) : (
                      item.quantity > 1 && <p className={cn('text-[12px]', soft)}>Qty {item.quantity}</p>
                    )}
                  </div>
                  <p className={cn('text-right font-medium tabular-nums', strong)}>
                    {usd(price.amountCents * item.quantity)}
                    {item.quantity > 1 && (
                      <span className={cn('block text-[12px] font-normal', soft)}>
                        {usd(price.amountCents)} each
                      </span>
                    )}
                  </p>
                </div>
              )
            );
          })}
          <div className={cn('space-y-4 border-t pt-4', dark ? 'border-white/20' : 'border-black/10')}>
            <p className={cn('flex justify-between font-medium', strong)}>
              Subtotal <span className='tabular-nums'>{usd(subtotalCents)}</span>
            </p>
            {coupon ? (
              <div className='flex justify-between'>
                <span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[13px] font-medium',
                      dark ? 'bg-white/15 text-white' : 'bg-black/6 text-[#1a1a1a]'
                    )}
                  >
                    {coupon.code ?? coupon.name}
                    <button
                      type='button'
                      aria-label='Remove promotion code'
                      onClick={() => adjustSession(session.id, { couponId: null })}
                    >
                      <X size={12} />
                    </button>
                  </span>
                  <span className={cn('mt-0.5 block text-[12px]', soft)}>{couponTerms(coupon)}</span>
                </span>
                <span className={cn('tabular-nums', soft)}>-{usd(discountCents)}</span>
              </div>
            ) : (
              session.allowPromotionCodes &&
              (entering ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    apply();
                  }}
                >
                  <div className='relative'>
                    <input
                      autoFocus
                      value={code}
                      onChange={(e) => (setCode(e.target.value), setWrong(''))}
                      aria-label='Promotion code'
                      placeholder='Add promotion code'
                      className={cn(
                        'h-10 w-full rounded-md px-3 pr-16 text-[14px] uppercase outline-none placeholder:normal-case',
                        dark
                          ? 'bg-white/10 text-white placeholder:text-white/50'
                          : 'bg-black/4 text-[#1a1a1a]'
                      )}
                    />
                    <button
                      type='submit'
                      className={cn('absolute top-2.5 right-3 text-[14px] font-medium', strong)}
                      disabled={!code.trim()}
                    >
                      Apply
                    </button>
                  </div>
                  {wrong && (
                    <p
                      role='alert'
                      className={cn('mt-1.5 text-[13px]', dark ? 'text-[#ffb3c0]' : 'text-[#df1b41]')}
                    >
                      {wrong}
                    </p>
                  )}
                </form>
              ) : (
                <button
                  type='button'
                  onClick={() => setEntering(true)}
                  className={cn(
                    'rounded-md px-3 py-2 text-[14px] font-medium',
                    dark ? 'bg-white/10 text-white' : 'bg-black/4 text-[#1a1a1a]/80'
                  )}
                >
                  Add promotion code
                </button>
              ))
            )}
            {trial > 0 && (
              <p className={cn('flex justify-between', soft)}>
                {trial} days free trial <span>{usd(0)}</span>
              </p>
            )}
            <p
              className={cn(
                'flex justify-between border-t pt-4 font-medium',
                strong,
                dark ? 'border-white/20' : 'border-black/10'
              )}
            >
              Total due{trial ? ' today' : ''} <span className='tabular-nums'>{usd(dueCents)}</span>
            </p>
          </div>
        </div>
      )}
      <div className='mt-auto hidden pt-10 @3xl/checkout:block'>
        <PoweredBy dark={dark} />
      </div>
    </div>
  );
}
