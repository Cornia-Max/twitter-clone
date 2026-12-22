import { useMemo, useState } from 'react';
import { SECOND, useNow } from '@/kernel/clock';
import { money, usd } from '@/world/money';
import { broker, cancel, orderTitle } from '../../engine/broker';
import { averagePrice, filledCents, filledShares, firstChance, isLive } from '../../engine/orders';
import { Choice, day, Line, moment, Pill, price, Screen, shares, Title, useNav } from './kit';
import { outcome } from './ticket';
import type { CashTransfer, Dividend } from '../../engine/broker';
import type { Order } from '../../engine/orders';

const STATE: Record<Order['state'], string> = {
  queued: 'Queued',
  open: 'Open',
  partially_filled: 'Partially filled',
  filled: 'Filled',
  canceled: 'Canceled',
  expired: 'Expired',
  rejected: 'Rejected'
};

function Row({
  title,
  sub,
  value,
  note,
  onOpen
}: {
  title: string;
  sub: string;
  value: string;
  note?: string;
  onOpen?: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={!onOpen}
      onClick={onOpen}
      className='flex w-full items-start justify-between gap-5 border-b border-(--rh-line) px-6 py-4.5 text-left text-[13px] leading-5 @3xl:px-0 @3xl:enabled:hover:bg-(--rh-soft)'
    >
      <span className='min-w-0'>
        <b className='block truncate'>{title}</b>
        <span className='text-(--rh-muted)'>{sub}</span>
      </span>
      <span className='shrink-0 text-right'>
        <span className='block tabular-nums'>{value}</span>
        {note && <span className='text-(--rh-muted)'>{note}</span>}
      </span>
    </button>
  );
}

export function OrderRow({ order, onOpen }: { order: Order; onOpen: () => void }): React.JSX.Element {
  const filled = filledShares(order);
  return (
    <Row
      title={`${order.symbol} ${orderTitle(order)}`}
      sub={day(order.closedAt ?? order.placedAt)}
      value={filled ? usd(filledCents(order)) : STATE[order.state]}
      note={
        filled
          ? `${shares(filled)} ${filled === 1 ? 'share' : 'shares'} at ${price(averagePrice(order))}`
          : order.cents !== undefined
            ? usd(order.cents)
            : `${shares(order.shares!)} ${order.shares === 1 ? 'share' : 'shares'}`
      }
      onOpen={onOpen}
    />
  );
}

type Item = { at: number; pending: boolean } & (
  | { kind: 'order'; order: Order }
  | { kind: 'transfer'; transfer: CashTransfer }
  | { kind: 'dividend'; dividend: Dividend }
);

export function History(): React.JSX.Element {
  const { navigate } = useNav();
  const [filter, setFilter] = useState<'all' | 'orders' | 'transfers' | 'dividends'>('all');
  const { orders, transfers, dividends } = broker.use((s) => ({
    orders: s.orders,
    transfers: s.transfers,
    dividends: s.dividends
  }));
  const [limit, setLimit] = useState(40);
  const items = useMemo(() => {
    const all: Item[] = [
      ...(filter === 'all' || filter === 'orders'
        ? orders.map((order): Item => ({
            kind: 'order',
            order,
            at: order.closedAt ?? order.placedAt,
            pending: isLive(order)
          }))
        : []),
      ...(filter === 'all' || filter === 'transfers'
        ? transfers.map((transfer): Item => ({
            kind: 'transfer',
            transfer,
            at: transfer.at,
            pending: transfer.status === 'pending'
          }))
        : []),
      ...(filter === 'all' || filter === 'dividends'
        ? dividends.map((dividend): Item => ({
            kind: 'dividend',
            dividend,
            at: dividend.payAt,
            pending: !dividend.paid
          }))
        : [])
    ];
    return all.sort((a, b) => b.at - a.at);
  }, [filter, orders, transfers, dividends]);
  const pending = items.filter((i) => i.pending);
  const done = items.filter((i) => !i.pending);
  const row = (item: Item): React.JSX.Element => {
    if (item.kind === 'order')
      return (
        <OrderRow key={item.order.id} order={item.order} onOpen={() => navigate(`/order/${item.order.id}`)} />
      );
    if (item.kind === 'dividend') {
      const d = item.dividend;
      return (
        <Row
          key={d.id}
          title={`Dividend from ${d.symbol}`}
          sub={d.paid ? day(d.payAt) : `Pays ${day(d.payAt)}`}
          value={`+${usd(d.cents)}`}
          note={`${shares(d.shares)} at ${price(d.perShare)}`}
        />
      );
    }
    const t = item.transfer;
    return (
      <Row
        key={t.id}
        title={`${t.kind === 'deposit' ? 'Deposit from' : 'Withdrawal to'} ${money.get().accounts[t.bankId]?.name ?? 'closed account'}`}
        sub={t.status === 'pending' ? `Settles ${day(t.settlesAt)}` : day(t.at)}
        value={`${t.kind === 'deposit' ? '+' : '-'}${usd(t.cents)}`}
        note={t.status === 'reversed' ? 'Returned' : t.status === 'pending' ? 'Pending' : undefined}
      />
    );
  };
  return (
    <Screen
      title='History'
      right={
        <Choice
          bare
          label='Filter'
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All' },
            { id: 'orders', label: 'Orders' },
            { id: 'transfers', label: 'Transfers' },
            { id: 'dividends', label: 'Dividends' }
          ]}
        />
      }
    >
      <div className='-mx-6 @3xl:mx-0'>
        {pending.length > 0 && (
          <section className='pt-4'>
            <div className='px-6 @3xl:px-0'>
              <Title>Pending</Title>
            </div>
            {pending.map(row)}
          </section>
        )}
        <section className='pt-8'>
          <div className='px-6 @3xl:px-0'>
            <Title>{pending.length ? 'Older' : 'Activity'}</Title>
          </div>
          {done.slice(0, limit).map(row)}
          {!done.length && (
            <p className='px-6 py-6 text-[13px] text-(--rh-muted) @3xl:px-0'>
              Your orders, transfers and dividends will show up here.
            </p>
          )}
          {done.length > limit && (
            <Pill tone='plain' className='mx-auto mt-6' onClick={() => setLimit(limit + 80)}>
              Show more
            </Pill>
          )}
        </section>
      </div>
    </Screen>
  );
}

export function OrderDetail({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const order = broker.use((s) => ({ order: s.orders.find((o) => o.id === id) })).order;
  const now = useNow(20 * SECOND);
  if (!order)
    return (
      <Screen title='Order'>
        <p className='pt-10 text-center text-[13px] text-(--rh-muted)'>This order is not in your account.</p>
      </Screen>
    );
  const filled = filledShares(order);
  const live = isLive(order);
  const { title, text } = outcome(order);
  return (
    <Screen
      title={`${order.symbol} ${orderTitle(order)}`}
      footer={
        live ? (
          <Pill tone='line' className='w-full' onClick={() => cancel(id)}>
            Cancel order
          </Pill>
        ) : undefined
      }
    >
      <h2 className='pt-6 text-[26px] leading-9'>{live ? STATE[order.state] : title}</h2>
      <p className='mt-1 mb-7 text-[13px] leading-5 text-(--rh-muted)'>{text}</p>
      <div className='space-y-4 border-y border-(--rh-line) py-5'>
        <Line label='Status' value={STATE[order.state]} />
        <Line label='Submitted' value={moment(order.placedAt)} />
        {order.closedAt && (
          <Line label={order.state === 'filled' ? 'Filled' : 'Closed'} value={moment(order.closedAt)} />
        )}
        <Line
          label={order.cents !== undefined ? 'Entered amount' : 'Entered quantity'}
          value={order.cents !== undefined ? usd(order.cents) : shares(order.shares!)}
        />
        {order.limit && order.type !== 'market' ? (
          <Line label='Limit price' value={price(order.limit)} />
        ) : null}
        {order.stop ? <Line label='Stop price' value={price(order.stop)} /> : null}
        <Line label='Time in force' value={order.tif === 'gtc' ? 'Good till canceled' : 'Good for day'} />
        {live && (
          <Line
            label='Trades from'
            value={firstChance(order, now) <= now ? 'Now' : moment(firstChance(order, now))}
          />
        )}
        {live && <Line label='Expires' value={moment(order.expiresAt)} />}
        {live && order.heldCents > 0 && <Line label='Buying power held' value={usd(order.heldCents)} />}
        <Line
          label='Filled quantity'
          value={filled ? `${shares(filled)} at ${price(averagePrice(order))}` : '0'}
        />
        <Line
          strong
          label={order.side === 'buy' ? 'Total cost' : 'Total credit'}
          value={usd(filledCents(order))}
        />
      </div>
      {order.fills.length > 1 && (
        <div className='space-y-3 pt-6'>
          <b className='text-[13px]'>Executions</b>
          {order.fills.map((f, i) => (
            <Line key={i} label={moment(f.at)} value={`${shares(f.shares)} at ${price(f.price)}`} />
          ))}
        </div>
      )}
      <button
        type='button'
        onClick={() => navigate(`/stocks/${order.symbol}`)}
        className='pt-7 text-[13px] font-bold text-(--rh-accent)'
      >
        View {order.symbol}
      </button>
    </Screen>
  );
}
