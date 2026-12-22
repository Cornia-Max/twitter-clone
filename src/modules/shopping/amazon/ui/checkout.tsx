import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { CheckCircle2, ChevronRight, Lock, Mail } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { methodOnFile, setMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { describeSource, PayWith, usePaymentSources } from '@/ui/pay-with';
import { playerEmail } from '@/world/comms';
import { addressLines, useAddress } from '../engine/cart';
import { beginCheckout, checkoutLines } from '../engine/checkout';
import { orderPath } from '../engine/messages';
import { orderById, placeOrder } from '../engine/orders';
import { usePrime } from '../engine/prime';
import { optionText } from '../engine/products';
import { quote } from '../engine/quote';
import { goesWith } from '../engine/recommend';
import { productById } from '../engine/products';
import { redeemGiftCard } from '../engine/gifts';
import { amazon } from '../engine/state';
import { AddressList } from './addresses';
import { Button, Field, Go, Note, Page, Picture, plain, Rule, TextButton, useDrawings } from './kit';
import { AmazonLogo, PrimeMark } from './logos';
import { Shelf, whenText } from './pieces';
import { signInPath, useMe, useShop } from './shop';
import { headline } from './status';
import { parcelStatus } from '../engine/shipping';
import type { ReactNode } from 'react';
import type { PaySource } from '@/contracts/money';
import type { Quote, QuoteParcel } from '../engine/quote';
import type { Speed } from '../engine/types';

/** The checkout has no menus: nothing should lead away from it. */
export function CheckoutHeader({ title }: { title: string }): React.JSX.Element {
  const { go } = useShop();
  return (
    <header className='flex h-[58px] shrink-0 items-center gap-3 border-b border-[#d5d9d9] bg-white px-4 text-[#0f1111] @3xl:px-8'>
      <button type='button' aria-label='Amazon home' onClick={() => go('/')}>
        <AmazonLogo className='mt-1.5 h-[24px] @3xl:h-[29px]' />
      </button>
      <h1 className='flex-1 truncate text-center text-[17px] @3xl:text-[24px]'>{title}</h1>
      <Lock size={18} className='text-[#888c8c]' />
    </header>
  );
}

function Step({
  n,
  title,
  done,
  action,
  children
}: {
  n: number;
  title: string;
  done?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <section className='mb-3 rounded-lg border border-[#d5d9d9] bg-white p-4 @3xl:p-5'>
      <div className='flex items-start gap-3'>
        <h2 className={cn('min-w-0 flex-1 text-[17px] leading-6 font-bold', !children && 'font-normal')}>
          {!done && `${n}  `}
          {done ?? title}
        </h2>
        {action}
      </div>
      {children && <div className='mt-3'>{children}</div>}
    </section>
  );
}

function Speeds({
  parcel,
  onChange
}: {
  parcel: QuoteParcel;
  onChange: (speed: Speed) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  return (
    <fieldset>
      <legend className='mb-1 font-bold'>Choose a delivery option:</legend>
      <div className='space-y-2'>
        {parcel.options.map((option) => (
          <label key={option.speed} className='flex cursor-pointer gap-2'>
            <input
              type='radio'
              name={`speed-${parcel.key}`}
              checked={option.speed === parcel.chosen.speed}
              onChange={() => onChange(option.speed)}
              className='mt-1 accent-[#2162a1]'
            />
            <span>
              <b className='text-[#0b7b3c]'>{whenText(option, now)}</b>
              <span className='block text-[13px] leading-[18px] text-[#565959]'>
                {option.prime && option.cents === 0 && (
                  <PrimeMark className='mr-1 inline-block h-[14px] align-[-3px]' />
                )}
                {option.cents === 0 ? 'FREE' : usd(option.cents)} {option.label.replace(/^FREE /, '')}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Totals({ sum, gift }: { sum: Quote; gift: number }): React.JSX.Element {
  const paidShipping = sum.shippingCents;
  const rows: [string, number][] = [
    ['Items:', sum.itemsCents],
    ['Shipping & handling:', paidShipping],
    ...(sum.importCents ? ([['Import fees deposit:', sum.importCents]] as [string, number][]) : []),
    ['Estimated tax to be collected:', sum.taxCents],
    ...(gift ? ([['Gift card:', -gift]] as [string, number][]) : [])
  ];
  return (
    <dl className='text-[13px] leading-[22px]'>
      {rows.map(([name, cents]) => (
        <div key={name} className='flex justify-between'>
          <dt>{name}</dt>
          <dd>
            {cents < 0 ? '-' : ''}
            {plain(Math.abs(cents))}
          </dd>
        </div>
      ))}
      <Rule className='my-2' />
      <div className='flex justify-between text-[18px] leading-7 font-bold'>
        <dt>Order total:</dt>
        <dd>{plain(sum.totalCents - gift)}</dd>
      </div>
    </dl>
  );
}

export function Checkout(): React.JSX.Element | null {
  const { go, wide } = useShop();
  const me = useMe();
  const address = useAddress();
  const prime = usePrime().active;
  const { checkout, giftCents, business } = amazon.use((s) => ({
    checkout: s.checkout,
    giftCents: s.giftCents,
    business: s.business
  }));
  const cart = amazon.use((s) => s.cart);
  usePaymentSources({ accounts: true });
  const [source, setSource] = useState<PaySource | null>(() => methodOnFile('amazon') ?? null);
  const [speeds, setSpeeds] = useState<Record<string, Speed>>({});
  const [open, setOpen] = useState<'address' | 'payment' | null>(null);
  const [useGift, setUseGift] = useState(true);
  const [code, setCode] = useState('');
  const [codeText, setCodeText] = useState<{ ok: boolean; text: string } | null>(null);
  const [po, setPo] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(MINUTE);

  useEffect(() => {
    if (!me) go(signInPath('/checkout'), { replace: true });
    else if (!checkout) beginCheckout();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the page opens
  }, [me?.id]);

  const lines = useMemo(() => checkoutLines(), [checkout, cart]); // eslint-disable-line react-hooks/exhaustive-deps
  const minute = now - (now % MINUTE);
  const sum = useMemo(
    () => quote(lines, address ?? { countryCode: 'US', region: '' }, speeds, { at: minute, prime }),
    [lines, address, speeds, minute, prime]
  );
  const flat = sum.parcels.flatMap((parcel) => parcel.lines);
  useDrawings(flat.map(({ product }) => product));
  if (!me) return null;

  const count = flat.reduce((n, { line }) => n + line.quantity, 0);
  const gift = useGift ? Math.min(giftCents, sum.totalCents) : 0;
  const due = sum.totalCents - gift;
  const known = describeSource(source);
  const addressOpen = open === 'address' || !address;
  const payOpen = !addressOpen && (open === 'payment' || (due > 0 && !known));
  const ready = !!address && (due === 0 || !!known) && !addressOpen && !payOpen && flat.length > 0;

  const place = (): void => {
    if (!checkout || !address || busy) return;
    setBusy(true);
    setProblem(null);
    const result = placeOrder({
      token: checkout.token,
      quote: quote(lines, address, speeds, { at: clock.now(), prime }),
      address,
      source: due > 0 ? source : null,
      useGiftBalance: useGift,
      ...(po.trim() && { po: po.trim().slice(0, 40) }),
      gift: lines.some((line) => line.gift)
    });
    setBusy(false);
    if (result.ok) {
      if (source) setMethodOnFile('amazon', source);
      go(`/thankyou/${result.order.id}`, { replace: true });
    } else setProblem(result.message);
  };

  if (!flat.length)
    return (
      <Page>
        <p className='mb-3 text-[18px]'>There is nothing to check out.</p>
        <Button onClick={() => go('/cart')}>Go to cart</Button>
      </Page>
    );

  const placeButton = (
    <Button className='w-full' disabled={!ready} busy={busy} onClick={place}>
      Place your order
    </Button>
  );
  const legal = (
    <p className='mt-2 text-center text-[12px] leading-4 text-[#565959]'>
      By placing your order, you agree to Amazon’s privacy notice and conditions of use.
    </p>
  );
  const summary = (
    <div className='rounded-lg border border-[#d5d9d9] bg-white p-4'>
      {ready ? (
        placeButton
      ) : (
        <Button className='w-full' disabled={!address || (due > 0 && !known)} onClick={() => setOpen(null)}>
          {addressOpen ? 'Use this address' : 'Use this payment method'}
        </Button>
      )}
      {legal}
      <Rule className='my-3' />
      <Totals sum={sum} gift={gift} />
      {prime && sum.shippingCents === 0 && (
        <p className='mt-1 text-[12px] text-[#0b7b3c]'>Your Prime savings include free delivery.</p>
      )}
    </div>
  );

  return (
    <div className='flex h-full flex-col bg-[#eaeded]'>
      <CheckoutHeader title={`Checkout (${count} item${count === 1 ? '' : 's'})`} />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className={cn('mx-auto p-3 @3xl:p-5', wide && 'flex max-w-[1180px] items-start gap-5')}>
          <div className='min-w-0 flex-1'>
            {problem && (
              <Note tone='error' title='There was a problem' className='mb-3'>
                <p>{problem}</p>
                <TextButton
                  onClick={() => {
                    setProblem(null);
                    setOpen('payment');
                  }}
                >
                  Choose another payment method
                </TextButton>
              </Note>
            )}
            <Step
              n={1}
              title='Select a delivery address'
              done={
                !addressOpen && address ? (
                  <>
                    <b>Delivering to {address.name}</b>
                    <span className='block text-[14px] leading-5'>{addressLines(address).join(', ')}</span>
                    {address.instructions && (
                      <span className='block text-[13px] leading-5 text-[#565959]'>
                        {address.instructions}
                      </span>
                    )}
                  </>
                ) : undefined
              }
              action={!addressOpen && <TextButton onClick={() => setOpen('address')}>Change</TextButton>}
            >
              {addressOpen ? <AddressList onChosen={() => setOpen(null)} /> : undefined}
            </Step>
            <Step
              n={2}
              title='Choose a payment method'
              done={
                !payOpen && !addressOpen && (known || due === 0) ? (
                  <b>
                    {due === 0 ? 'Paying with Amazon Gift Card balance' : `Paying with ${known?.title ?? ''}`}
                  </b>
                ) : undefined
              }
              action={
                !payOpen && !addressOpen && <TextButton onClick={() => setOpen('payment')}>Change</TextButton>
              }
            >
              {payOpen ? (
                <div>
                  {giftCents > 0 && (
                    <label className='mb-3 flex items-start gap-2 border-b border-[#e7e9e9] pb-3'>
                      <input
                        type='checkbox'
                        checked={useGift}
                        onChange={(event) => setUseGift(event.target.checked)}
                        className='mt-1 accent-[#2162a1]'
                      />
                      <span>
                        Use your <b>{plain(giftCents)}</b> Amazon Gift Card balance
                      </span>
                    </label>
                  )}
                  <PayWith
                    value={source}
                    onChange={(next) => {
                      setSource(next);
                      setOpen('payment');
                    }}
                    allowAccounts
                    label='Payment method'
                    appearance={{
                      list: 'space-y-2',
                      row: 'rounded-lg border border-[#d5d9d9] p-3',
                      rowSelected: 'rounded-lg border border-[#fbd8b4] bg-[#fcf5ee] p-3',
                      add: 'flex items-center gap-2 text-[#2162a1]'
                    }}
                  />
                  <form
                    className='mt-4 flex max-w-[380px] items-end gap-2'
                    onSubmit={(event) => {
                      event.preventDefault();
                      const result = redeemGiftCard(code);
                      setCodeText(
                        result.ok
                          ? { ok: true, text: `${usd(result.cents)} was added to your balance.` }
                          : { ok: false, text: result.message }
                      );
                      if (result.ok) setCode('');
                    }}
                  >
                    <Field
                      label='Gift card or promotional code'
                      placeholder='Enter code'
                      value={code}
                      autoComplete='off'
                      onChange={(event) => setCode(event.target.value)}
                      className='flex-1'
                    />
                    <Button type='submit' tone='white' disabled={!code.trim()}>
                      Apply
                    </Button>
                  </form>
                  {codeText && (
                    <p
                      role='status'
                      className={cn('mt-1 text-[13px]', codeText.ok ? 'text-[#0b7b3c]' : 'text-[#c40000]')}
                    >
                      {codeText.text}
                    </p>
                  )}
                  <Button className='mt-4' disabled={due > 0 && !known} onClick={() => setOpen(null)}>
                    Use this payment method
                  </Button>
                </div>
              ) : undefined}
            </Step>
            {business?.status === 'approved' && (
              <Step n={3} title='Business order information'>
                <Field
                  label='PO number (optional)'
                  value={po}
                  onChange={(event) => setPo(event.target.value)}
                  className='max-w-[260px]'
                />
                <p className='mt-1 text-[12px] text-[#565959]'>
                  It will appear on the invoice for {business.name}.
                </p>
              </Step>
            )}
            <Step n={business?.status === 'approved' ? 4 : 3} title='Review items and shipping'>
              {addressOpen || payOpen ? undefined : (
                <div className='space-y-4'>
                  {sum.parcels.map((parcel) => (
                    <div key={parcel.key} className='rounded-lg border border-[#d5d9d9] p-3 @3xl:p-4'>
                      <p className='mb-2 text-[17px] leading-6 font-bold text-[#0b7b3c]'>
                        Arriving {whenText(parcel.chosen, now)}
                      </p>
                      <div className='grid grid-cols-1 gap-4 @2xl:grid-cols-[minmax(0,1fr)_260px]'>
                        <div className='space-y-3'>
                          {parcel.lines.map(({ line, product, unitCents: unit, short }) => (
                            <div key={`${product.id}${line.choice.join()}`} className='flex gap-3'>
                              <Picture product={product} className='size-[84px] shrink-0' />
                              <div className='min-w-0'>
                                <p className='line-clamp-2 font-bold'>{product.title}</p>
                                {product.options && (
                                  <p className='text-[13px]'>{optionText(product, line.choice)}</p>
                                )}
                                <p className='font-bold text-[#b12704]'>{plain(unit)}</p>
                                <p className='text-[13px]'>Quantity: {line.quantity}</p>
                                {short !== undefined && (
                                  <p className='text-[13px] text-[#c40000]'>
                                    {short ? `Only ${short} left` : 'Out of stock'}
                                  </p>
                                )}
                                <p className='text-[12px] text-[#565959]'>Sold by {parcel.seller}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                        <Speeds
                          parcel={parcel}
                          onChange={(speed) => setSpeeds({ ...speeds, [parcel.key]: speed })}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Step>
            {!wide && summary}
            {wide && ready && (
              <div className='flex items-center gap-5 rounded-lg border border-[#d5d9d9] bg-white p-4'>
                <Button busy={busy} onClick={place}>
                  Place your order
                </Button>
                <b className='text-[18px]'>Order total: {plain(due)}</b>
              </div>
            )}
          </div>
          {wide && <aside className='sticky top-5 w-[290px] shrink-0'>{summary}</aside>}
        </div>
      </div>
    </div>
  );
}

export function ThankYou({ id }: { id: string }): React.JSX.Element {
  const { go } = useShop();
  const order = amazon.use(() => orderById(id));
  const now = useNow(MINUTE);
  if (!order) return <Page>We can’t find this order.</Page>;
  const products = order.lines.flatMap(({ productId }) => productById(productId) ?? []);
  return (
    <div className='min-h-full bg-white pb-10'>
      <Page width='max-w-[1000px]'>
        <div className='rounded-lg border border-[#d5d9d9] p-5'>
          <p className='flex items-center gap-2 text-[18px] leading-6 font-bold text-[#0b7b3c]'>
            <CheckCircle2 size={22} /> Order placed, thank you!
          </p>
          <p className='mt-1 flex items-center gap-1.5'>
            <Mail size={15} /> Confirmation will be sent to {playerEmail()?.email ?? 'your email'}.
          </p>
          <p className='mt-2'>
            <b>Shipping to {order.address.name},</b> {addressLines(order.address).join(', ')}
          </p>
          <Rule className='my-4' />
          {order.parcels.map((parcel) => (
            <div key={parcel.id} className='mb-4 flex flex-wrap items-center gap-4'>
              <div className='min-w-[170px] flex-1'>
                <p className='text-[17px] font-bold'>{headline(parcel, parcelStatus(parcel, now), now)}</p>
                <p className='text-[13px] text-[#565959]'>
                  {parcel.lines.length} item{parcel.lines.length === 1 ? '' : 's'} by {parcel.carrier}
                </p>
              </div>
              <div className='flex gap-2'>
                {parcel.lines.slice(0, 4).map((i) => {
                  const product = productById(order.lines[i].productId);
                  return product && <Picture key={i} product={product} className='size-[72px]' />;
                })}
              </div>
            </div>
          ))}
          <Go to={orderPath(order)} className='flex items-center'>
            Review or edit your recent orders <ChevronRight size={16} />
          </Go>
        </div>
        <Button tone='white' className='mt-4 w-full @2xl:w-auto' onClick={() => go('/')}>
          Continue shopping
        </Button>
      </Page>
      <div className='mx-auto mt-3 max-w-[1000px]'>
        <Shelf
          title='You might also need'
          products={products.flatMap((product) => goesWith(product, 5)).slice(0, 12)}
        />
      </div>
    </div>
  );
}
