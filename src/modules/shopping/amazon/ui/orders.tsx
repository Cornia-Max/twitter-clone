import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Search as SearchIcon } from 'lucide-react';
import { DAY } from '@/kernel/clock';
import { useAccount } from '@/world/accounts';
import { localDate, localText } from '../../shared/zone';
import { addressLines, addToCart } from '../engine/cart';
import { boughtBefore } from '../engine/lists';
import { orderPath, trackPath } from '../engine/messages';
import { orderById } from '../engine/orders';
import { stockOf } from '../engine/pricing';
import { productById } from '../engine/products';
import { cancelReturn, parcelOfLine, returnState } from '../engine/returns';
import { parcelStatus } from '../engine/shipping';
import { amazon } from '../engine/state';
import { startChat } from '../engine/support';
import css from './amazon.module.css';
import {
  Button,
  Crumbs,
  Go,
  Page,
  PageTitle,
  Picture,
  plain,
  Rule,
  Select,
  TextButton,
  useDrawings
} from './kit';
import { Tile } from './pieces';
import { headline } from './status';
import { signInPath, useShop, useMinute } from './shop';
import type { StoredOrder } from '../engine/orders';
import type { OrderLine, ReturnCase } from '../engine/types';

const date = (at: number): string => localText(at, { month: 'long', day: 'numeric', year: 'numeric' });

export function NeedsSignIn({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { go, path } = useShop();
  const me = useAccount('amazon');
  if (me) return <>{children}</>;
  return (
    <Page>
      <h1 className='text-[24px] leading-8'>Sign in to see this page</h1>
      <p className='my-3 text-[#565959]'>
        Your orders, lists and account details are kept with your account.
      </p>
      <Button onClick={() => go(signInPath(path))}>Sign in</Button>
    </Page>
  );
}

const RETURN_TEXT: Record<ReturnCase['status'], string> = {
  started: 'Return started',
  picked_up: 'Return picked up',
  refunded: 'Refund issued',
  replaced: 'Replaced',
  canceled: 'Return canceled'
};

/** What can be done with a thing from an order, the most likely first. */
function Actions({ order, index }: { order: StoredOrder; index: number }): React.JSX.Element {
  const { go, wide } = useShop();
  const now = useMinute();
  const line = order.lines[index];
  const parcel = parcelOfLine(order, index);
  const status = parcel && parcelStatus(parcel, now);
  const delivered = status?.stage === 'delivered';
  const product = productById(line.productId);
  const canReturn = returnState(order, index, now).open;
  const buttons: [string, () => void, boolean?][] = [
    ...(parcel &&
    status &&
    status.stage !== 'canceled' &&
    !(delivered && now - (status.deliveredAt ?? 0) > 14 * DAY)
      ? ([['Track package', () => go(trackPath(order, parcel)), !delivered]] as [
          string,
          () => void,
          boolean?
        ][])
      : []),
    ...(canReturn
      ? ([['Return or replace items', () => go(`/return/${order.id}?i=${index}`)]] as [string, () => void][])
      : []),
    ...(delivered && line.gone < line.quantity
      ? ([['Write a product review', () => go(`/review/${line.productId}`)]] as [string, () => void][])
      : []),
    [
      'Get help',
      () => {
        startChat(order.id);
        go('/chat');
      }
    ]
  ];
  return (
    <div className={cn('flex flex-col gap-2', wide ? 'w-[230px]' : 'mt-3')}>
      {buttons.slice(0, wide ? 4 : 3).map(([label, run, strong]) => (
        <Button key={label} small tone={strong ? 'yellow' : 'white'} onClick={run}>
          {label}
        </Button>
      ))}
      {!wide && product && stockOf(product, now).left > 0 && delivered && (
        <Button
          small
          tone='white'
          onClick={() => {
            addToCart(product, { choice: line.choice });
            go('/cart');
          }}
        >
          Buy it again
        </Button>
      )}
    </div>
  );
}

function LineRow({ order, index }: { order: StoredOrder; index: number }): React.JSX.Element {
  const now = useMinute();
  const { go, wide } = useShop();
  const line: OrderLine = order.lines[index];
  const product = productById(line.productId);
  const { until, open } = returnState(order, index, now);
  const cases = order.returns.filter((entry) => entry.line === index && entry.status !== 'canceled');
  return (
    <div className='flex gap-3'>
      <Go to={`/dp/${line.productId}`} plain label={line.title} className='shrink-0'>
        {product ? (
          <Picture product={product} className='size-[90px]' />
        ) : (
          <span className='block size-[90px] bg-[#f0f2f2]' />
        )}
      </Go>
      <div className='min-w-0 flex-1'>
        <Go to={`/dp/${line.productId}`} className='line-clamp-2'>
          {line.title}
        </Go>
        <p className='text-[13px] text-[#565959]'>
          {line.quantity > 1 && `Qty: ${line.quantity}. `}
          {line.optionText}
        </p>
        <p className='text-[12px] leading-4 text-[#565959]'>Sold by: {line.seller}</p>
        {until !== null && !cases.length && (
          <p className='text-[12px] leading-4 text-[#565959]'>
            Return or replace items: {open ? 'Eligible through' : 'Window closed on'} {date(until)}
          </p>
        )}
        {cases.map((entry) => (
          <p key={entry.id} className='mt-1 text-[13px] leading-[18px]'>
            <b className='text-[#0b7b3c]'>{RETURN_TEXT[entry.status]}</b>
            {entry.status === 'started' &&
              `: pickup ${localText(entry.pickupAt, { weekday: 'long', month: 'short', day: 'numeric' })}${entry.want === 'replacement' ? '' : `, refund ${plain(entry.refundCents)}`}. `}
            {entry.status === 'picked_up' && `, refund ${plain(entry.refundCents)} when it arrives.`}
            {entry.status === 'refunded' && `: ${plain(entry.refundCents)}`}
            {entry.status === 'started' && entry.want !== 'replacement' && (
              <TextButton onClick={() => cancelReturn(order.id, entry.id)}>Cancel return</TextButton>
            )}
          </p>
        ))}
        {(order.cases ?? [])
          .filter((entry) => entry.line === index)
          .slice(-1)
          .map((entry) => (
            <p key={entry.at} className='mt-1 text-[13px] leading-[18px]'>
              {entry.outcome === 'paid' ? (
                <b className='text-[#0b7b3c]'>Refunded after your claim</b>
              ) : entry.outcome ? (
                <b>Claim closed without a refund</b>
              ) : (
                <>
                  <b className='text-[#c45500]'>Claim under review</b>: we’ll email you by {date(entry.due)}
                </>
              )}
            </p>
          ))}
        {wide && product && stockOf(product, now).left > 0 && (
          <span className='mt-2 flex gap-2'>
            <Button
              small
              onClick={() => {
                addToCart(product, { choice: line.choice });
                go('/cart');
              }}
            >
              Buy it again
            </Button>
            <Button small tone='white' onClick={() => go(`/dp/${line.productId}`)}>
              View your item
            </Button>
          </span>
        )}
      </div>
    </div>
  );
}

function OrderCard({ order }: { order: StoredOrder }): React.JSX.Element {
  const now = useMinute();
  const { wide } = useShop();
  const paid = order.chargedCents + order.giftCents;
  return (
    <article className='mb-5 overflow-hidden rounded-lg border border-[#d5d9d9] bg-white'>
      <header className='flex flex-wrap gap-x-9 gap-y-1 border-b border-[#d5d9d9] bg-[#f0f2f2] px-4 py-3 text-[12px] leading-4 text-[#565959] @3xl:text-[13px] @3xl:leading-5'>
        <span>
          {order.from ? 'SENT BY' : 'ORDER PLACED'}
          <span className='block text-[#0f1111]'>{order.from ? order.from.name : date(order.at)}</span>
        </span>
        <span>
          TOTAL
          <span className='block text-[#0f1111]'>{order.from ? 'Gift' : plain(paid)}</span>
        </span>
        {wide && (
          <span>
            SHIP TO
            <span className='block text-[#0f1111]'>{order.address.name}</span>
          </span>
        )}
        <span className='w-full @3xl:ml-auto @3xl:w-auto @3xl:text-right'>
          ORDER # {order.id}
          <span className='block'>
            <Go to={orderPath(order)}>View order details</Go>
            {'  '}
            {!order.from && (
              <>
                <span className='mx-1.5'>|</span>
                <Go to={`/invoice/${order.id}`}>View invoice</Go>
              </>
            )}
          </span>
        </span>
      </header>
      {order.from?.message && <p className='px-4 pt-3 text-[15px] italic'>“{order.from.message}”</p>}
      {order.parcels.map((parcel) => {
        const status = parcelStatus(parcel, now);
        return (
          <section key={parcel.id} className='border-b border-[#e7e9e9] p-4 last:border-0'>
            <h2
              className={cn(
                'mb-2 text-[17px] leading-6 font-bold',
                status.late && status.stage !== 'delivered' && 'text-[#c45500]'
              )}
            >
              {headline(parcel, status, now)}
              {status.stage === 'delivered' && (
                <span className='block text-[14px] leading-5 font-normal'>{status.history[0].text}</span>
              )}
            </h2>
            <div className={cn(wide && 'flex justify-between gap-6')}>
              <div className='min-w-0 flex-1 space-y-4'>
                {parcel.lines.map((i) => (
                  <LineRow key={i} order={order} index={i} />
                ))}
              </div>
              <Actions order={order} index={parcel.lines[0]} />
            </div>
          </section>
        );
      })}
    </article>
  );
}

const TABS = ['Orders', 'Buy Again', 'Not Yet Shipped', 'Cancelled Orders'] as const;

export function Orders(): React.JSX.Element {
  const me = useAccount('amazon');
  const now = useMinute();
  const { go, layout } = useShop();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Orders');
  const [text, setText] = useState('');
  const [range, setRange] = useState('90');
  const orders = amazon.use((s) => s.orders).filter(({ accountId }) => accountId === me?.id);
  useDrawings(
    orders.slice(0, 10).flatMap(({ lines }) => lines.flatMap(({ productId }) => productById(productId) ?? []))
  );
  const years = [...new Set(orders.map(({ at }) => localDate(at).year))];
  const wanted = text.trim().toLowerCase();
  const stages = (order: StoredOrder): string[] =>
    order.parcels.map((parcel) => parcelStatus(parcel, now).stage);
  const list = orders
    .filter((order) =>
      wanted
        ? order.id.includes(wanted) || order.lines.some(({ title }) => title.toLowerCase().includes(wanted))
        : range === '90' || range === '30'
          ? order.at > now - Number(range) * DAY
          : localDate(order.at).year === Number(range)
    )
    .filter((order) =>
      tab === 'Not Yet Shipped'
        ? stages(order).includes('ordered')
        : tab === 'Cancelled Orders'
          ? stages(order).every((stage) => stage === 'canceled')
          : true
    );
  return (
    <Page width='max-w-[980px]'>
      {layout === 'desk' && (
        <Crumbs items={[{ label: 'Your Account', to: '/account' }, { label: 'Your Orders' }]} />
      )}
      <div className='mb-3 flex flex-wrap items-center justify-between gap-3'>
        <PageTitle>Your Orders</PageTitle>
        <label className='flex h-[34px] w-full items-center gap-2 rounded border border-[#888c8c] bg-white px-2.5 @2xl:w-[330px]'>
          <SearchIcon size={16} className='text-[#565959]' />
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Search all orders'
            aria-label='Search all orders'
            className='min-w-0 flex-1 bg-transparent outline-none'
          />
        </label>
      </div>
      <div
        className={cn('mb-3 flex gap-5 overflow-x-auto border-b border-[#d5d9d9] whitespace-nowrap', css.row)}
        role='tablist'
      >
        {TABS.map((name) => (
          <button
            key={name}
            type='button'
            role='tab'
            aria-selected={tab === name}
            onClick={() => (name === 'Buy Again' ? go('/buy-again') : setTab(name))}
            className={cn(
              'border-b-2 pb-2',
              tab === name ? 'border-[#e77600] font-bold' : 'border-transparent text-[#2162a1]'
            )}
          >
            {name}
          </button>
        ))}
      </div>
      <p className='mb-4 flex items-center gap-2'>
        <b>
          {list.length} order{list.length === 1 ? '' : 's'}
        </b>{' '}
        placed in
        <Select aria-label='Time' value={range} onChange={(event) => setRange(event.target.value)}>
          <option value='30'>last 30 days</option>
          <option value='90'>past 3 months</option>
          {years.map((year) => (
            <option key={year}>{year}</option>
          ))}
        </Select>
      </p>
      {list.map((order) => (
        <OrderCard key={order.id} order={order} />
      ))}
      {!list.length && (
        <p className='py-8 text-center text-[#565959]'>
          {wanted
            ? 'No orders match your search.'
            : tab === 'Orders'
              ? `Looks like you haven’t placed an order in ${range === '90' ? 'the past 3 months' : range === '30' ? 'the last 30 days' : range}.`
              : tab === 'Not Yet Shipped'
                ? 'All your orders have shipped.'
                : 'You have no cancelled orders.'}
        </p>
      )}
    </Page>
  );
}

function Amounts({ order }: { order: StoredOrder }): React.JSX.Element {
  const rows: [string, number][] = [
    ['Item(s) Subtotal:', order.itemsCents],
    ['Shipping & Handling:', order.shippingCents],
    ['Estimated tax to be collected:', order.taxCents],
    ...(order.importCents ? ([['Import fees:', order.importCents]] as [string, number][]) : []),
    ...(order.giftCents ? ([['Gift Card:', -order.giftCents]] as [string, number][]) : []),
    ['Grand Total:', order.chargedCents],
    ...(order.refundedCents ? ([['Refund Total:', order.refundedCents]] as [string, number][]) : [])
  ];
  return (
    <dl>
      {rows.map(([name, cents]) => (
        <div
          key={name}
          className={cn('flex justify-between gap-6', /Grand|Refund/.test(name) && 'font-bold')}
        >
          <dt>{name}</dt>
          <dd>
            {cents < 0 ? '-' : ''}
            {plain(Math.abs(cents))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function useMyOrder(id: string): StoredOrder | undefined {
  const me = useAccount('amazon');
  const order = amazon.use(() => orderById(id));
  return order?.accountId === me?.id ? order : undefined;
}

export const NoOrder = (): React.JSX.Element => (
  <Page>
    <p className='mb-2 text-[17px]'>We can’t find this order in your account.</p>
    <Go to='/orders'>See all orders</Go>
  </Page>
);

export function OrderPage({ id }: { id: string }): React.JSX.Element {
  const order = useMyOrder(id);
  const now = useMinute();
  const { layout, go } = useShop();
  if (!order) return <NoOrder />;
  return (
    <Page width='max-w-[980px]'>
      {layout === 'desk' && (
        <Crumbs
          items={[
            { label: 'Your Account', to: '/account' },
            { label: 'Your Orders', to: '/orders' },
            { label: 'Order Details' }
          ]}
        />
      )}
      <PageTitle>Order Details</PageTitle>
      <div className='mb-3 flex flex-wrap justify-between gap-2 text-[#565959]'>
        <span>
          Order placed {date(order.at)} <span className='mx-1.5'>|</span> Order # {order.id}
        </span>
        <Go to={`/invoice/${order.id}`}>View invoice</Go>
      </div>
      <div className='mb-4 grid gap-5 rounded-lg border border-[#d5d9d9] bg-white p-4 text-[14px] @2xl:grid-cols-3'>
        <div>
          <b>Ship to</b>
          <p>{order.address.name}</p>
          {addressLines(order.address).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div>
          <b>Payment method</b>
          <p>{order.paidWith}</p>
          {order.business && (
            <p className='mt-1 text-[13px] text-[#565959]'>
              {order.business.name}
              {order.business.po && `, PO ${order.business.po}`}
            </p>
          )}
          {order.replaces && (
            <p className='mt-1 text-[13px]'>
              Replaces <Go to={`/orders/${order.replaces}`}>{order.replaces}</Go>
            </p>
          )}
        </div>
        <div>
          <b>Order Summary</b>
          <Amounts order={order} />
        </div>
      </div>
      <OrderCard order={order} />
      {order.parcels.map((parcel) => (
        <button
          key={parcel.id}
          type='button'
          onClick={() => go(trackPath(order, parcel))}
          className='mb-2 flex w-full items-center justify-between rounded-lg border border-[#d5d9d9] bg-white px-4 py-3 text-left hover:bg-[#f7fafa]'
        >
          <span>
            <b>{headline(parcel, parcelStatus(parcel, now), now)}</b>
            <span className='block text-[13px] text-[#565959]'>
              {parcel.carrier} {parcel.tracking}
            </span>
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
    </Page>
  );
}

export function Invoice({ id }: { id: string }): React.JSX.Element {
  const order = useMyOrder(id);
  if (!order) return <NoOrder />;
  return (
    <Page width='max-w-[760px]'>
      <h1 className='text-center text-[19px] leading-7 font-bold'>Final Details for Order #{order.id}</h1>
      <p className='mb-4 text-center'>
        <Go to={orderPath(order)}>Back to order</Go>
      </p>
      <div className='border border-[#0f1111] text-[13px]'>
        <p className='p-3 font-bold'>
          Order Placed: <span className='font-normal'>{date(order.at)}</span>
          <br />
          Amazon.com order number: <span className='font-normal'>{order.id}</span>
          <br />
          Order Total: {plain(order.chargedCents)}
          {order.business && (
            <>
              <br />
              Business: <span className='font-normal'>{order.business.name}</span>
              {order.business.po && (
                <>
                  <br />
                  PO number: <span className='font-normal'>{order.business.po}</span>
                </>
              )}
            </>
          )}
        </p>
        <Rule />
        <table className='w-full'>
          <thead>
            <tr className='text-left'>
              <th className='px-3 pt-3'>Items Ordered</th>
              <th className='px-3 pt-3 text-right'>Price</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line, i) => (
              <tr key={i} className='align-top'>
                <td className='px-3 py-2'>
                  {line.quantity} of: <i>{line.title}</i>
                  <span className='block text-[#565959]'>
                    Sold by: {line.seller}. Condition: New{line.optionText ? `. ${line.optionText}` : ''}
                  </span>
                </td>
                <td className='px-3 py-2 text-right'>{plain(line.unitCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Rule />
        <div className='grid grid-cols-1 gap-5 p-3 @2xl:grid-cols-2'>
          <div>
            <b>Shipping Address:</b>
            <p>{order.address.name}</p>
            {addressLines(order.address).map((line) => (
              <p key={line}>{line}</p>
            ))}
            <b className='mt-2 block'>Payment Method:</b>
            <p>{order.paidWith}</p>
          </div>
          <Amounts order={order} />
        </div>
      </div>
    </Page>
  );
}

export function BuyAgain(): React.JSX.Element {
  const me = useAccount('amazon');
  amazon.use((s) => s.orders);
  const again = boughtBefore(me?.id).map(({ product }) => product);
  useDrawings(again);
  return (
    <Page width='max-w-[1200px]'>
      <PageTitle className='mb-4'>Buy Again</PageTitle>
      {again.length ? (
        <div className='grid grid-cols-2 gap-x-4 gap-y-7 @2xl:grid-cols-3 @5xl:grid-cols-5'>
          {again.map((product) => (
            <Tile key={product.id} product={product} />
          ))}
        </div>
      ) : (
        <p className='py-8 text-[#565959]'>
          Things you buy will be here, so that you can get them again. <Go to='/deals'>See today’s deals</Go>
        </p>
      )}
    </Page>
  );
}
