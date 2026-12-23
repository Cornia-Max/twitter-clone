import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { changeLine, MOST_PER_LINE, useAddress } from '../engine/cart';
import { hasWarehouses } from '../engine/shipping';
import { beginCheckout } from '../engine/checkout';
import { toggleListed } from '../engine/lists';
import { stockOf, unitCents } from '../engine/pricing';
import { usePrime } from '../engine/prime';
import { optionText, productById } from '../engine/products';
import { isBusiness, quote } from '../engine/quote';
import { forYou } from '../engine/recommend';
import { amazon } from '../engine/state';
import { Button, Go, Picture, plain, Rule, Stepper, TextButton, useDrawings } from './kit';
import { DeliveryText, Shelf, StockText } from './pieces';
import { productPath, signInPath, useMe, useShop } from './shop';
import type { CartLine, Product } from '../engine/types';

const Bar = (): React.JSX.Element => <span className='hidden text-[#d5d9d9] @2xl:inline'>|</span>;

function Line({
  line,
  product,
  saved
}: {
  line: CartLine;
  product: Product;
  saved?: boolean;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const prime = usePrime().active;
  const { left } = stockOf(product, now);
  const cents = unitCents(product, {
    at: now,
    choice: line.choice,
    quantity: line.quantity,
    prime,
    business: isBusiness()
  });
  const moved = cents - line.cents;
  return (
    <article className='flex gap-3 py-4'>
      {!saved && (
        <input
          type='checkbox'
          aria-label='Select this item'
          checked={line.selected !== false && left > 0}
          disabled={left === 0}
          onChange={(event) => changeLine(line, { selected: event.target.checked })}
          className='mt-9 size-4 shrink-0 accent-[#2162a1] @2xl:mt-16'
        />
      )}
      <Go to={productPath(product.id)} plain label={product.title} className='shrink-0'>
        <Picture product={product} className='size-[96px] @2xl:size-[170px]' />
      </Go>
      <div className='min-w-0 flex-1'>
        <div className='flex flex-col gap-x-4 @2xl:flex-row @2xl:justify-between'>
          <Go
            to={productPath(product.id)}
            plain
            className='line-clamp-2 text-[15px] leading-5 hover:text-[#c45500] @2xl:text-[18px] @2xl:leading-6'
          >
            {product.title}
          </Go>
          <b className='shrink-0 text-[18px] leading-6'>{plain(cents)}</b>
        </div>
        {left > 20 ? (
          <p className='text-[12px] text-[#0b7b3c]'>In Stock</p>
        ) : (
          <StockText product={product} className='text-[12px]' />
        )}
        <DeliveryText product={product} short />
        {moved !== 0 && line.cents > 0 && (
          <p className='text-[13px] leading-[18px] text-[#565959]'>
            {moved < 0 ? 'Now ' : 'The price went up by '}
            <b className={cn(moved < 0 && 'text-[#0b7b3c]')}>{plain(Math.abs(moved))}</b>
            {moved < 0 && ' less than when you added it'}
          </p>
        )}
        {product.options && <p className='text-[13px]'>{optionText(product, line.choice)}</p>}
        <label className='flex items-center gap-1.5 text-[13px]'>
          <input
            type='checkbox'
            checked={!!line.gift}
            onChange={(event) => changeLine(line, { gift: event.target.checked })}
            className='accent-[#2162a1]'
          />
          This is a gift
        </label>
        <div className='mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[13px]'>
          {saved ? (
            <Button
              small
              tone='white'
              disabled={left === 0}
              onClick={() => changeLine(line, { saved: false, selected: true, cents })}
            >
              Move to cart
            </Button>
          ) : (
            <Stepper
              value={line.quantity}
              most={Math.min(MOST_PER_LINE, Math.max(1, left))}
              onChange={(quantity) => changeLine(line, quantity ? { quantity } : null)}
            />
          )}
          <TextButton onClick={() => changeLine(line, null)}>Delete</TextButton>
          {!saved && (
            <>
              <Bar />
              <TextButton onClick={() => changeLine(line, { saved: true })}>Save for later</TextButton>
            </>
          )}
          <Bar />
          <TextButton
            onClick={() => {
              if (toggleListed(product)) toast('Moved to your list');
              changeLine(line, null);
            }}
          >
            Move to list
          </TextButton>
        </div>
      </div>
    </article>
  );
}

export function Cart(): React.JSX.Element {
  const { go, wide } = useShop();
  const me = useMe();
  const cart = amazon.use((s) => s.cart);
  const address = useAddress();
  const prime = usePrime().active;
  const now = useNow(MINUTE);
  const rows = cart.flatMap((line) => {
    const product = productById(line.productId);
    return product ? [{ line, product }] : [];
  });
  useDrawings(rows.map(({ product }) => product));
  const active = rows.filter(({ line }) => !line.saved);
  const later = rows.filter(({ line }) => line.saved);
  const chosen = active.filter(
    ({ line, product }) => line.selected !== false && stockOf(product, now).left > 0
  );
  const sum = quote(
    chosen.map(({ line }) => line),
    address ?? { countryCode: 'US', region: '' },
    {},
    { at: now, prime }
  );
  const count = chosen.reduce((n, { line }) => n + line.quantity, 0);
  const missing = Math.max(0, 35_00 - sum.itemsCents);
  const checkout = (): void => {
    beginCheckout();
    go(me ? '/checkout' : signInPath('/checkout'));
  };
  const subtotal = (
    <>
      Subtotal{wide ? ` (${count} item${count === 1 ? '' : 's'})` : ''}: <b>{plain(sum.itemsCents)}</b>
    </>
  );
  const box = (
    <div className='bg-white p-4 @3xl:p-5'>
      {count > 0 && !prime && (!address || hasWarehouses(address.countryCode)) && (
        <div className='mb-3 text-[13px] leading-[18px]'>
          <span className='mb-1.5 block h-2.5 overflow-hidden rounded-full border border-[#888c8c]'>
            <span
              className='block h-full bg-[#067d62]'
              style={{ width: `${Math.min(100, (sum.itemsCents / 35_00) * 100)}%` }}
            />
          </span>
          {missing ? (
            <>
              Add <b>{plain(missing)}</b> of eligible items to your order to qualify for FREE Shipping.
            </>
          ) : (
            <span className='text-[#0b7b3c]'>Your order qualifies for FREE Shipping.</span>
          )}
        </div>
      )}
      <p className='mb-3 text-[20px] leading-7'>{subtotal}</p>
      <Button className='w-full' disabled={!count} onClick={checkout}>
        {wide ? 'Proceed to checkout' : `Proceed to checkout (${count} item${count === 1 ? '' : 's'})`}
      </Button>
    </div>
  );
  const picks = <Shelf title='Recommended for you' products={forYou(now, 14)} />;
  return (
    <div className={cn('min-h-full pb-10', wide ? 'bg-[#eaeded]' : 'bg-white')}>
      <div className={cn('mx-auto', wide && 'flex max-w-[1500px] items-start gap-5 p-5')}>
        <div className='min-w-0 flex-1'>
          {!wide && active.length > 0 && box}
          <section className='bg-white px-4 @3xl:p-5'>
            {active.length ? (
              <>
                {wide && <h1 className='text-[28px] leading-9'>Shopping Cart</h1>}
                <div className='flex justify-between'>
                  <TextButton
                    onClick={() => {
                      const on = chosen.length < active.length;
                      for (const { line } of active) changeLine(line, { selected: on });
                    }}
                  >
                    {chosen.length < active.length ? 'Select all items' : 'Deselect all items'}
                  </TextButton>
                  {wide && <span className='text-[#565959]'>Price</span>}
                </div>
                <Rule className='mt-1' />
                <div className='divide-y divide-[#d5d9d9]'>
                  {active.map(({ line, product }) => (
                    <Line key={`${product.id}${line.choice.join()}`} line={line} product={product} />
                  ))}
                </div>
                <Rule />
                {wide && <p className='pt-2 text-right text-[18px] leading-6'>{subtotal}</p>}
              </>
            ) : (
              <div className='py-8 text-center @3xl:py-4 @3xl:text-left'>
                <h1 className='text-[24px] leading-8 font-bold'>Your Amazon Cart is empty</h1>
                <p className='mt-1 mb-4'>
                  <Go to='/deals'>Shop today’s deals</Go>
                </p>
                {!me && (
                  <span className='flex flex-col gap-2 @3xl:flex-row'>
                    <Button onClick={() => go(signInPath('/cart'))}>Sign in to your account</Button>
                    <Button tone='white' onClick={() => go('/register')}>
                      Sign up now
                    </Button>
                  </span>
                )}
              </div>
            )}
          </section>
          {later.length > 0 && (
            <section className='mt-4 bg-white px-4 @3xl:p-5'>
              <h2 className='text-[20px] leading-7 font-bold'>Saved for later ({later.length})</h2>
              <div className='divide-y divide-[#d5d9d9]'>
                {later.map(({ line, product }) => (
                  <Line key={`${product.id}${line.choice.join()}`} line={line} product={product} saved />
                ))}
              </div>
            </section>
          )}
          <div className='mt-5 bg-white py-4 @3xl:p-5'>{picks}</div>
        </div>
        {wide && active.length > 0 && <div className='sticky top-5 w-[300px] shrink-0'>{box}</div>}
      </div>
    </div>
  );
}
