import { useState } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { usd } from '@/world/money';
import { discountOf } from '../../engine/catalog';
import { createSubscription, periodEnd } from '../../engine/subscriptions';
import { isRecurring, stripe } from '../../engine/state';
import { Button, Field, Input, Select } from '../kit/controls';
import { day, priceLabel } from '../kit/format';
import { Banner, EditorFrame } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { CustomerSelect } from '../pay/customer-select';
import { MethodPicker, testChoice } from '../pay/method-picker';
import { couponTerms } from './coupons';
import { useDashboard } from './live';
import { ProductForm } from './product-form';
import type { Chosen } from '../pay/method-picker';

export default function SubscriptionEditor(): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go, back } = useNav();
  const [customerId, setCustomer] = useState<string | undefined>(
    parsePath(path).query.get('customer') ?? undefined
  );
  const { prices, products, coupons } = stripe.use((s) => ({
    prices: s.prices,
    products: s.products,
    coupons: s.coupons
  }));
  const [priceId, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [trial, setTrial] = useState('');
  const [couponId, setCoupon] = useState('');
  const [chosen, setChosen] = useState<Chosen | null>(live ? null : testChoice('pm_card_visa'));
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const price = prices[priceId];
  const count = Math.max(1, Math.min(9999, Math.floor(Number(quantity)) || 1));
  const trialDays = Math.max(0, Math.min(730, Math.floor(Number(trial)) || price?.trialDays || 0));
  const gross = price && price.interval !== 'metered' ? price.amountCents * count : 0;
  const cut = discountOf(coupons[couponId], gross);
  const now = clock.now();
  const create = (): void => {
    if (!customerId || !price || !chosen) return;
    const { subscription, payment } = createSubscription(live, {
      customerId,
      priceId,
      quantity: count,
      trialDays,
      couponId: couponId || undefined,
      card: chosen.card,
      methodId: chosen.methodId,
      source: chosen.source,
      outcome: chosen.outcome
    });
    if (payment && payment.status !== 'succeeded')
      return setError(payment.failure?.message ?? 'The card was declined.');
    go(`/subscriptions/${subscription.id}`, { replace: true });
  };
  return (
    <EditorFrame
      title='Create a subscription'
      onClose={() => back()}
      actions={
        <Button kind='primary' size='medium' disabled={!customerId || !price || !chosen} onClick={create}>
          Create subscription
        </Button>
      }
    >
      <div className='mx-auto grid max-w-[1080px] gap-10 p-5 @4xl/page:grid-cols-[1fr_340px] @4xl/page:p-10'>
        <div className='max-w-[560px] space-y-6'>
          {error && (
            <Banner tone='red' title='The first payment failed'>
              {error}
            </Banner>
          )}
          <CustomerSelect live={live} value={customerId} onChange={setCustomer} optional={false} />
          <section>
            <h2 className='mb-2 text-[16px] font-bold'>Pricing</h2>
            <div className='grid grid-cols-[1fr_90px] gap-3'>
              <Field label='Product'>
                <Select
                  value={priceId}
                  onChange={setPrice}
                  options={[
                    { value: '', label: 'Find a product…' },
                    ...Object.values(prices)
                      .filter(
                        (p) => p.live === live && p.active && isRecurring(p) && products[p.productId]?.active
                      )
                      .map((p) => ({
                        value: p.id,
                        label: `${products[p.productId].name} · ${priceLabel(p)}`
                      }))
                  ]}
                />
              </Field>
              <Field label='Quantity'>
                <Input
                  inputMode='numeric'
                  value={quantity}
                  disabled={price?.interval === 'metered'}
                  onChange={setQuantity}
                />
              </Field>
            </div>
            <Button kind='plain' className='mt-2 px-0' onClick={() => setAdding(true)}>
              + Add a new product
            </Button>
          </section>
          <div className='grid grid-cols-2 gap-3'>
            <Field label='Free trial days' optional>
              <Input
                inputMode='numeric'
                value={trial}
                placeholder={price?.trialDays ? String(price.trialDays) : '0'}
                onChange={setTrial}
              />
            </Field>
            <Field label='Coupon' optional>
              <Select
                value={couponId}
                onChange={setCoupon}
                options={[
                  { value: '', label: 'No coupon' },
                  ...Object.values(coupons)
                    .filter((c) => c.live === live && c.valid)
                    .map((c) => ({ value: c.id, label: `${c.name} · ${couponTerms(c)}` }))
                ]}
              />
            </Field>
          </div>
          <section>
            <h2 className='mb-2 text-[16px] font-bold'>Payment method</h2>
            <p className='mb-3 text-[14px] text-[#596171]'>
              Charge this card now and at the start of every billing period.
            </p>
            <MethodPicker
              key={`${live}${customerId}`}
              live={live}
              customerId={customerId}
              onChange={setChosen}
            />
          </section>
        </div>
        <aside className='h-fit rounded-lg bg-[#f5f6f8] p-5 text-[14px]'>
          <h2 className='mb-3 text-[16px] font-bold'>Summary</h2>
          {price ? (
            <dl className='space-y-2'>
              <div className='flex justify-between gap-4'>
                <dt>{products[price.productId]?.name}</dt>
                <dd className='tabular-nums'>{price.interval === 'metered' ? 'Usage' : usd(gross)}</dd>
              </div>
              {cut > 0 && (
                <div className='flex justify-between text-[#596171]'>
                  <dt>Discount</dt>
                  <dd className='tabular-nums'>-{usd(cut)}</dd>
                </div>
              )}
              <div className='flex justify-between border-t border-[#d8dee4] pt-2 font-semibold'>
                <dt>{trialDays ? `Due ${day(now + trialDays * DAY, true)}` : 'Due today'}</dt>
                <dd className='tabular-nums'>{usd(gross - cut)}</dd>
              </div>
              <p className='pt-1 text-[13px] text-[#6a7383]'>
                {trialDays
                  ? `Starts with ${trialDays} free days.`
                  : `Renews on ${day(periodEnd(now, price), true)}.`}
              </p>
            </dl>
          ) : (
            <p className='text-[#6a7383]'>Choose a product to see what the customer pays.</p>
          )}
        </aside>
      </div>
      {adding && (
        <ProductForm
          live={live}
          onClose={(made) => {
            setAdding(false);
            const added = made?.defaultPriceId && stripe.get().prices[made.defaultPriceId];
            if (added && isRecurring(added)) setPrice(added.id);
          }}
        />
      )}
    </EditorFrame>
  );
}
