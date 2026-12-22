import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { createLink } from '../../engine/catalog';
import { itemsTotal } from '../../engine/api-objects';
import { isRecurring, stripe } from '../../engine/state';
import { CheckoutView } from '../checkout/checkout-view';
import { Button, Checkbox, Field, Input, Radio, Select, TextArea } from '../kit/controls';
import { priceLabel } from '../kit/format';
import { EditorFrame, Tabs } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { useDashboard } from './live';
import { ProductForm } from './product-form';
import type { LineItem, Link, Session } from '../../engine/types';

export default function LinkEditor(): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const { path, go, back } = useNav();
  const asked = parsePath(path).query.get('price');
  const { prices, products } = stripe.use((s) => ({ prices: s.prices, products: s.products }));
  const [items, setItems] = useState<LineItem[]>(
    asked && prices[asked] ? [{ priceId: asked, quantity: 1 }] : []
  );
  const [tab, setTab] = useState<'Payment page' | 'After payment'>('Payment page');
  const [adding, setAdding] = useState(false);
  const [options, setOptions] = useState({
    allowPromotionCodes: false,
    collectPhone: false,
    collectAddress: false,
    adjustableQuantity: false
  });
  const [submitType, setSubmitType] = useState<Link['submitType']>('auto');
  const [after, setAfter] = useState<'page' | 'redirect'>('page');
  const [message, setMessage] = useState('');
  const [redirect, setRedirect] = useState('');
  const badUrl = after === 'redirect' && !/^https?:\/\/[^\s/]+\.[^\s/]+/.test(redirect.trim());

  const choices = Object.values(prices)
    .filter(
      (p) =>
        p.live === live && p.active && products[p.productId]?.active && !items.some((i) => i.priceId === p.id)
    )
    .map((p) => ({ value: p.id, label: `${products[p.productId].name} · ${priceLabel(p)}` }));
  const recurring = items.some((i) => prices[i.priceId] && isRecurring(prices[i.priceId]));
  const preview = useMemo(
    (): Session => ({
      id: 'preview',
      live,
      mode: recurring ? 'subscription' : 'payment',
      items,
      status: 'open',
      createdAt: clock.now(),
      expiresAt: clock.now() + DAY,
      metadata: {},
      allowPromotionCodes: options.allowPromotionCodes,
      uiMode: 'hosted_page',
      totalCents: itemsTotal(items)
    }),
    [items, live, recurring, options.allowPromotionCodes]
  );
  const draft: Link = {
    ...options,
    id: 'preview',
    slug: '',
    live,
    items,
    active: true,
    createdAt: 0,
    submitType,
    metadata: {},
    views: 0,
    uses: 0
  };
  const create = (): void => {
    const link = createLink(live, items, {
      ...options,
      submitType,
      confirmation: after === 'page' && message.trim() ? message.trim() : undefined,
      redirectUrl: after === 'redirect' ? redirect.trim() : undefined
    });
    go(`/payment-links/${link.id}`, { replace: true });
  };
  return (
    <EditorFrame
      title='Create a payment link'
      onClose={() => back()}
      actions={
        <Button kind='primary' size='medium' disabled={!items.length || badUrl} onClick={create}>
          Create link
        </Button>
      }
    >
      <div className='flex min-h-full flex-col @5xl/page:flex-row'>
        <div className='w-full shrink-0 p-5 @5xl/page:w-[440px] @5xl/page:border-r @5xl/page:border-[#ebeef1] @5xl/page:p-8'>
          <Tabs tabs={['Payment page', 'After payment']} value={tab} onChange={setTab} />
          {tab === 'Payment page' ? (
            <div className='space-y-7'>
              <section>
                <h2 className='mb-3 text-[16px] font-bold'>Product</h2>
                {items.map((item) => (
                  <div
                    key={item.priceId}
                    className='mb-2 flex items-center gap-3 rounded-lg p-3 text-[14px] shadow-[0_0_0_1px_#d8dee4]'
                  >
                    <span className='min-w-0 flex-1'>
                      <span className='block truncate font-semibold'>
                        {products[prices[item.priceId].productId]?.name}
                      </span>
                      <span className='text-[13px] text-[#6a7383]'>{priceLabel(prices[item.priceId])}</span>
                    </span>
                    <span className='w-14'>
                      <Input
                        aria-label='Quantity'
                        inputMode='numeric'
                        value={String(item.quantity)}
                        onChange={(v) =>
                          setItems(
                            items.map((i) =>
                              i === item
                                ? {
                                    ...i,
                                    quantity: Math.max(1, Math.min(99, Number(v.replace(/\D/g, '')) || 1))
                                  }
                                : i
                            )
                          )
                        }
                      />
                    </span>
                    <button
                      type='button'
                      aria-label='Remove product'
                      onClick={() => setItems(items.filter((i) => i !== item))}
                      className='rounded p-1 text-[#6a7383] hover:bg-[#f5f6f8]'
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                {(!items.length || !recurring) && choices.length > 0 && (
                  <Select
                    aria-label='Find a product'
                    value=''
                    onChange={(priceId) => priceId && setItems([...items, { priceId, quantity: 1 }])}
                    options={[
                      { value: '', label: items.length ? 'Add another product…' : 'Find a product…' },
                      ...choices
                    ]}
                  />
                )}
                <Button
                  kind='plain'
                  className='mt-2 px-0'
                  icon={<Plus size={14} />}
                  onClick={() => setAdding(true)}
                >
                  Add a new product
                </Button>
              </section>
              <section className='space-y-3'>
                <h2 className='text-[16px] font-bold'>Options</h2>
                <Checkbox
                  label='Allow promotion codes'
                  checked={options.allowPromotionCodes}
                  onChange={(allowPromotionCodes) => setOptions({ ...options, allowPromotionCodes })}
                />
                <Checkbox
                  label='Let customers adjust quantity'
                  checked={options.adjustableQuantity}
                  onChange={(adjustableQuantity) => setOptions({ ...options, adjustableQuantity })}
                />
                <Checkbox
                  label='Collect customers’ addresses'
                  checked={options.collectAddress}
                  onChange={(collectAddress) => setOptions({ ...options, collectAddress })}
                />
                <Checkbox
                  label='Require customers to provide a phone number'
                  checked={options.collectPhone}
                  onChange={(collectPhone) => setOptions({ ...options, collectPhone })}
                />
              </section>
              {!recurring && (
                <Field label='Call to action' hint='Text on the button of the payment page.'>
                  <Select
                    value={submitType}
                    onChange={setSubmitType}
                    options={[
                      { value: 'auto', label: 'Pay' },
                      { value: 'book', label: 'Book' },
                      { value: 'donate', label: 'Donate' }
                    ]}
                  />
                </Field>
              )}
            </div>
          ) : (
            <div className='space-y-4'>
              <Radio
                name='after'
                checked={after === 'page'}
                onSelect={() => setAfter('page')}
                label='Show confirmation page'
                description='Hosted by Stripe.'
              />
              {after === 'page' && (
                <Field label='Replace default with custom message' optional className='pl-6'>
                  <TextArea
                    maxLength={500}
                    value={message}
                    onChange={setMessage}
                    placeholder='Thank you! Your download link is on its way.'
                  />
                </Field>
              )}
              <Radio
                name='after'
                checked={after === 'redirect'}
                onSelect={() => setAfter('redirect')}
                label='Don’t show confirmation page'
                description='Redirect customers to your website.'
              />
              {after === 'redirect' && (
                <Field
                  className='pl-6'
                  error={redirect && badUrl ? 'Enter a full address, starting with https://' : undefined}
                >
                  <Input
                    aria-label='Website address'
                    value={redirect}
                    onChange={setRedirect}
                    placeholder='https://example.com/thanks'
                  />
                </Field>
              )}
            </div>
          )}
        </div>
        <div className='hidden min-w-0 flex-1 flex-col items-center bg-[#f5f6f8] p-8 @5xl/page:flex'>
          <p className='mb-4 self-start text-[14px] font-semibold text-[#596171]'>Preview</p>
          <div className='relative h-[520px] w-full max-w-[720px] overflow-hidden rounded-lg bg-white shadow-[0_7px_14px_#30313d1f,0_3px_6px_#0000001a]'>
            <div className='flex h-7 items-center gap-1.5 border-b border-[#ebeef1] px-3'>
              {[0, 1, 2].map((i) => (
                <span key={i} className='size-2 rounded-full bg-[#d8dee4]' />
              ))}
              <span className='mx-auto text-[11px] text-[#6a7383]'>buy.stripe.com</span>
            </div>
            {items.length ? (
              <div className='absolute top-7 left-0 h-[820px] w-[1200px] origin-top-left scale-60'>
                <CheckoutView session={preview} merchant={merchant} link={draft} preview />
              </div>
            ) : (
              <p className='grid h-full place-items-center text-[14px] text-[#6a7383]'>
                Choose a product to see the payment page.
              </p>
            )}
          </div>
        </div>
      </div>
      {adding && (
        <ProductForm
          live={live}
          onClose={(made) => {
            setAdding(false);
            if (made?.defaultPriceId) setItems([...items, { priceId: made.defaultPriceId, quantity: 1 }]);
          }}
        />
      )}
    </EditorFrame>
  );
}
