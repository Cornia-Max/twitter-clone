import { clock, DAY } from '@/kernel/clock';
import { pricesOf, stripe } from '../../engine/state';
import { itemsTotal } from '../../engine/api-objects';
import { CheckoutView } from '../checkout/checkout-view';
import type { Merchant, Session } from '../../engine/types';

/** Checkout with the merchant's own first product, small. */
export function brandingPreview(merchant: Merchant): React.JSX.Element {
  const product = Object.values(stripe.get().products).find((p) => p.active && pricesOf(p.id).length);
  if (!product)
    return (
      <p className='rounded-lg bg-[#f5f6f8] p-6 text-[14px] text-[#596171]'>
        Add a product to see your payment page here.
      </p>
    );
  const price = pricesOf(product.id)[0];
  const items = [{ priceId: price.id, quantity: 1 }];
  const session: Session = {
    id: 'preview',
    live: true,
    mode: price.interval === 'one_time' ? 'payment' : 'subscription',
    items,
    status: 'open',
    createdAt: clock.now(),
    expiresAt: clock.now() + DAY,
    metadata: {},
    allowPromotionCodes: false,
    uiMode: 'hosted_page',
    totalCents: itemsTotal(items)
  };
  return (
    <div className='relative h-[440px] overflow-hidden rounded-lg shadow-[0_0_0_1px_#d8dee4]'>
      <div className='absolute top-0 left-0 h-[880px] w-[1100px] origin-top-left scale-50'>
        <CheckoutView session={session} merchant={merchant} preview />
      </div>
    </div>
  );
}
