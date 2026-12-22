import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, ChevronDown, ChevronUp, Delete, Info, X } from 'lucide-react';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { money, usd } from '@/world/money';
import { broker, check, fundsOf, orderTitle, place, sellable } from '../../engine/broker';
import { nextOpen, sessionAt } from '../../engine/calendar';
import { COLLAR, filledCents, filledShares, isLive, neededCents } from '../../engine/orders';
import { Choice, Input, Line, Pill, Sheet, price as dollars, shares as count, useNav } from './kit';
import type { ReactNode } from 'react';
import type { Quote } from '../../engine/book';
import type { Brokerage, Ticket } from '../../engine/broker';
import type { Order, OrderType } from '../../engine/orders';

type Side = Ticket['side'];
type Unit = 'dollars' | 'shares';

interface Form {
  side: Side;
  type: OrderType;
  unit: Unit;
  amount: string;
  limit: string;
  stop: string;
  tif: 'gfd' | 'gtc';
  extended: boolean;
}
const BLANK: Omit<Form, 'side'> = {
  type: 'market',
  unit: 'dollars',
  amount: '',
  limit: '',
  stop: '',
  tif: 'gfd',
  extended: false
};

const number = (text: string): number => Number(text.replace(/[$,\s]/g, '')) || 0;
const TYPES: { id: OrderType; name: (side: Side) => string; about: (side: Side) => string }[] = [
  {
    id: 'market',
    name: (s) => (s === 'buy' ? 'Buy order' : 'Sell order'),
    about: (s) =>
      s === 'buy'
        ? 'Buy now at the best price there is. Orders for whole shares never pay more than 5% above the last price.'
        : 'Sell now at the best price there is.'
  },
  {
    id: 'limit',
    name: () => 'Limit order',
    about: (s) => (s === 'buy' ? 'Buy only at your price or lower.' : 'Sell only at your price or higher.')
  },
  {
    id: 'stop',
    name: () => 'Stop order',
    about: (s) =>
      s === 'buy'
        ? 'When the price rises to your stop price, a market order goes out.'
        : 'When the price falls to your stop price, a market order goes out.'
  },
  {
    id: 'stop_limit',
    name: () => 'Stop limit order',
    about: () => 'When the stop price is reached, a limit order goes out at your limit price.'
  }
];

interface Draft {
  form: Form;
  set: (patch: Partial<Form>) => void;
  ticket: Ticket;
  estimate: { label: string; value: string };
  available: string;
  sharesHeld: number;
  open: boolean;
}

function useDraft(quote: Quote, own: Brokerage, first: Side): Draft {
  const [form, setForm] = useState<Form>({ ...BLANK, side: first });
  const state = broker.use((s) => ({
    orders: s.orders,
    transfers: s.transfers,
    trades: s.trades,
    lots: s.lots
  }));
  const cash = money.use((s) => s.accounts[own.cashId]?.balanceCents ?? 0);
  const now = useNow(15 * SECOND);
  const inShares = form.unit === 'shares' || form.type !== 'market';
  const amount = number(form.amount);
  const limit = form.type === 'limit' || form.type === 'stop_limit' ? number(form.limit) : undefined;
  const ticket: Ticket = {
    symbol: quote.symbol,
    name: quote.name,
    side: form.side,
    type: form.type,
    ...(inShares ? { shares: amount } : { cents: Math.round(amount * 100) }),
    limit,
    stop: form.type === 'stop' || form.type === 'stop_limit' ? number(form.stop) : undefined,
    tif: form.type === 'market' ? 'gfd' : form.tif,
    extended: form.type === 'limit' && form.extended
  };
  const at = limit ?? quote.price;
  const held = sellable(quote.symbol);
  return {
    form,
    ticket,
    set: (patch) =>
      setForm((f) => {
        const next = { ...f, ...patch };
        if (patch.side && patch.side !== f.side) next.amount = '';
        if (patch.type && patch.type !== 'market') next.unit = 'shares';
        if (next.unit !== f.unit) next.amount = patch.amount ?? '';
        return next;
      }),
    estimate: inShares
      ? { label: form.side === 'buy' ? 'Estimated cost' : 'Estimated credit', value: dollars(amount * at) }
      : {
          label: 'Estimated quantity',
          value: amount ? count(Math.round((amount / quote.price) * 1e6) / 1e6) : '0'
        },
    available:
      form.side === 'buy'
        ? `${usd(fundsOf(cash, state, now).buyingPower)} buying power available`
        : `${count(held)} ${held === 1 ? 'share' : 'shares'} available`,
    sharesHeld: held,
    open: sessionAt(now) === 'regular'
  };
}

/** What will happen, in one paragraph, from the order itself. */
function Summary({
  ticket,
  quote,
  open
}: {
  ticket: Ticket;
  quote: Quote;
  open: boolean;
}): React.JSX.Element {
  const what =
    ticket.cents !== undefined
      ? `${usd(ticket.cents)} of ${ticket.symbol}`
      : `${count(ticket.shares!)} ${ticket.shares === 1 ? 'share' : 'shares'} of ${ticket.symbol}`;
  const later = new Date(nextOpen(clock.now())).toLocaleString('en-US', {
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit'
  });
  return (
    <p>
      You are placing a {ticket.tif === 'gtc' ? 'good till canceled' : 'good for day'}{' '}
      {orderTitle(ticket).toLowerCase()} order for {what}
      {ticket.type === 'market' ? ` based on the current price of ${dollars(quote.price)}.` : '.'}{' '}
      {ticket.limit
        ? `Your order will only be filled at ${dollars(ticket.limit)} per share or ${ticket.side === 'buy' ? 'lower' : 'higher'}. `
        : ''}
      {ticket.stop ? `It starts when ${ticket.symbol} reaches ${dollars(ticket.stop)}. ` : ''}
      {ticket.type === 'market' && ticket.shares && ticket.side === 'buy'
        ? `We hold ${usd(neededCents(ticket, quote.price))} until it is filled, up to ${Math.round((COLLAR - 1) * 100)}% above the current price. `
        : ''}
      {open || ticket.extended
        ? ''
        : `The market is closed. Your order will be queued and can be filled from ${later}. `}
      {ticket.side === 'sell' ? 'The money settles on the next business day.' : ''}
    </p>
  );
}

function ExtraFields({ draft, quote }: { draft: Draft; quote: Quote }): React.JSX.Element | null {
  const { form, set } = draft;
  if (form.type === 'market') return null;
  return (
    <>
      {(form.type === 'stop' || form.type === 'stop_limit') && (
        <Field label='Stop price'>
          <Input
            name='stop'
            inputMode='decimal'
            className='text-right'
            placeholder={dollars(quote.price)}
            value={form.stop}
            onChange={(e) => set({ stop: e.target.value })}
          />
        </Field>
      )}
      {form.type !== 'stop' && (
        <Field label='Limit price'>
          <Input
            name='limit'
            inputMode='decimal'
            className='text-right'
            placeholder={dollars(quote.price)}
            value={form.limit}
            onChange={(e) => set({ limit: e.target.value })}
          />
        </Field>
      )}
      <Field label='Time in force'>
        <Choice
          label='Time in force'
          className='w-full'
          value={form.tif}
          onChange={(tif) => set({ tif })}
          options={[
            { id: 'gfd', label: 'Good for day' },
            { id: 'gtc', label: 'Good till canceled' }
          ]}
        />
      </Field>
      {form.type === 'limit' && (
        <Field label='Trading hours'>
          <Choice
            label='Trading hours'
            className='w-full'
            value={form.extended ? 'all' : 'regular'}
            onChange={(v) => set({ extended: v === 'all' })}
            options={[
              { id: 'regular', label: 'Market hours' },
              { id: 'all', label: '24 hour market' }
            ]}
          />
        </Field>
      )}
    </>
  );
}

const Field = ({
  label,
  sub,
  children
}: {
  label: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <div className='flex items-center justify-between gap-3'>
    <span className='text-[13px] leading-[22px]'>
      {label}
      {sub}
    </span>
    <span className='w-[136px] shrink-0'>{children}</span>
  </div>
);

/* --------------------------------------------------------- web ---------------------------------------------------- */

export function OrderPanel({ quote, own }: { quote: Quote; own: Brokerage }): React.JSX.Element {
  const { navigate } = useNav();
  const draft = useDraft(quote, own, 'buy');
  const { form, set, ticket } = draft;
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const [placed, setPlaced] = useState<string | null>(null);
  const held = broker.use((s) => s.lots.some((l) => l.symbol === quote.symbol));
  const review = (): void => {
    const verdict = check(ticket);
    setProblem(verdict.ok ? null : verdict);
    if (verdict.ok) setStep('review');
  };
  const submit = (): void => {
    const result = place(ticket);
    if (!result.ok) {
      setProblem(result);
      return setStep('edit');
    }
    setPlaced(result.order.id);
    setStep('edit');
    set({ amount: '' });
  };
  const edit = (patch: Partial<Form>): void => {
    set(patch);
    setProblem(null);
    setStep('edit');
  };
  if (placed)
    return (
      <Panel>
        <Receipt id={placed} onDone={() => setPlaced(null)} />
      </Panel>
    );
  return (
    <Panel>
      <div role='tablist' className='flex gap-3 border-b border-(--rh-edge) px-6 text-[13.5px] font-bold'>
        {(held ? (['buy', 'sell'] as const) : (['buy'] as const)).map((side) => (
          <button
            key={side}
            type='button'
            role='tab'
            aria-selected={form.side === side}
            onClick={() => edit({ side })}
            className='h-[52px] border-b-2 border-transparent aria-selected:border-(--rh-accent) aria-selected:text-(--rh-accent)'
          >
            {side === 'buy' ? 'Buy' : 'Sell'} {quote.symbol}
          </button>
        ))}
      </div>
      <div className='space-y-3 px-6 pt-4 pb-6'>
        <Field
          label='Order type'
          sub={
            <span
              className='flex items-center gap-1.5 text-(--rh-muted)'
              title={TYPES.find((t) => t.id === form.type)!.about(form.side)}
            >
              {form.type === 'market'
                ? 'Market'
                : TYPES.find((t) => t.id === form.type)!
                    .name(form.side)
                    .replace(' order', '')}{' '}
              <Info size={14} />
            </span>
          }
        >
          <Choice
            label='Order type'
            className='w-full'
            value={form.type}
            onChange={(type) => edit({ type })}
            options={TYPES.map((t) => ({ id: t.id, label: t.name(form.side) }))}
          />
        </Field>
        {form.type === 'market' && (
          <Field label={form.side === 'buy' ? 'Buy in' : 'Sell in'}>
            <Choice
              label={form.side === 'buy' ? 'Buy in' : 'Sell in'}
              className='w-full'
              value={form.unit}
              onChange={(unit) => edit({ unit })}
              options={[
                { id: 'dollars', label: 'Dollars' },
                { id: 'shares', label: 'Shares' }
              ]}
            />
          </Field>
        )}
        <Field label={form.unit === 'dollars' ? 'Amount' : 'Shares'}>
          <Input
            name='amount'
            inputMode='decimal'
            aria-label={form.unit === 'dollars' ? 'Amount' : 'Shares'}
            className='text-right'
            placeholder={form.unit === 'dollars' ? '$0.00' : '0'}
            value={form.amount}
            onChange={(e) =>
              edit({
                amount:
                  form.unit === 'dollars' && e.target.value && !e.target.value.startsWith('$')
                    ? `$${e.target.value}`
                    : e.target.value === '$'
                      ? ''
                      : e.target.value
              })
            }
            onKeyDown={(e) => e.key === 'Enter' && review()}
          />
        </Field>
        <ExtraFields draft={{ ...draft, set: edit }} quote={quote} />
        <div className='border-t border-(--rh-edge) pt-3.5'>
          <Line strong label={draft.estimate.label} value={draft.estimate.value} />
        </div>
        {problem && (
          <div role='alert' className='pt-1 text-[13px] leading-5'>
            <b className='flex items-center gap-1.5'>
              <Info size={14} className='text-(--rh-accent)' /> {problem.title}
            </b>
            <p className='mt-1 text-(--rh-muted)'>{problem.message}</p>
            {problem.title === 'Not Enough Buying Power' && (
              <button
                type='button'
                className='mt-2 font-bold text-(--rh-accent)'
                onClick={() => navigate('/transfer/deposit')}
              >
                Deposit funds
              </button>
            )}
          </div>
        )}
        {step === 'review' && (
          <div className='pt-1 text-[13px] leading-5'>
            <Summary ticket={ticket} quote={quote} open={draft.open} />
          </div>
        )}
        <div className='space-y-3 pt-4'>
          <Pill className='w-full' onClick={step === 'edit' ? review : submit}>
            {step === 'edit' ? 'Review order' : 'Submit order'}
          </Pill>
          {step === 'review' && (
            <Pill tone='line' className='w-full' onClick={() => setStep('edit')}>
              Edit
            </Pill>
          )}
        </div>
      </div>
      <button
        type='button'
        disabled={form.side === 'buy'}
        onClick={() => edit({ unit: 'shares', amount: String(draft.sharesHeld) })}
        className='block w-full border-t border-(--rh-edge) py-3.5 text-center text-[13px]'
      >
        {draft.available}
        {form.side === 'sell' && <b className='ml-2 text-(--rh-accent)'>Sell all</b>}
      </button>
      <p className='border-t border-(--rh-edge) py-3.5 text-center text-[13px]'>Individual investing</p>
    </Panel>
  );
}

export const Panel = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className='rounded-[4px] border border-(--rh-edge) bg-(--rh-panel) shadow-[0_6px_24px_rgba(0,0,0,0.07)]'>
    {children}
  </div>
);

/** What became of the order: filled after a moment, or waiting. */
function Receipt({ id, onDone }: { id: string; onDone: () => void }): React.JSX.Element | null {
  const { navigate } = useNav();
  const order = broker.use((s) => ({ order: s.orders.find((o) => o.id === id) })).order;
  if (!order) return null;
  const { title, text } = outcome(order);
  return (
    <div className='flex min-h-full flex-col px-6 py-6'>
      <div className='flex flex-1 flex-col justify-center'>
        <span
          className={cn(
            'mb-5 grid size-12 place-items-center rounded-full border-2 border-(--rh-accent) text-(--rh-accent)',
            order.state === 'open' && 'animate-pulse'
          )}
        >
          {order.state === 'rejected' ? <X size={24} /> : <Check size={24} />}
        </span>
        <h2 className='text-[22px] leading-8 font-medium'>{title}</h2>
        <p className='mt-2 text-[13px] leading-5 text-(--rh-muted)'>{text}</p>
        <div className='mt-6 space-y-3 border-t border-(--rh-edge) pt-4'>
          <Line
            label={order.side === 'buy' ? 'Shares purchased' : 'Shares sold'}
            value={count(filledShares(order))}
          />
          <Line
            label={order.side === 'buy' ? 'Total cost' : 'Total credit'}
            value={usd(filledCents(order))}
          />
        </div>
      </div>
      <div className='mt-7 space-y-3'>
        <Pill className='w-full' onClick={onDone}>
          Done
        </Pill>
        <Pill tone='line' className='w-full' onClick={() => navigate(`/order/${id}`)}>
          View order
        </Pill>
      </div>
    </div>
  );
}

export function outcome(order: Order): { title: string; text: string } {
  const what = `${order.side === 'buy' ? 'bought' : 'sold'}`;
  const filled = filledShares(order);
  if (order.state === 'filled')
    return {
      title: `${order.symbol} ${what === 'bought' ? 'purchase' : 'sale'} complete`,
      text: `You ${what} ${count(filled)} ${filled === 1 ? 'share' : 'shares'} of ${order.name} for ${usd(filledCents(order))}.`
    };
  if (order.state === 'queued')
    return {
      title: 'Order queued',
      text: `Your order can be filled from ${new Date(nextOpen(order.placedAt)).toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. You can cancel it until then.`
    };
  if (order.state === 'partially_filled')
    return {
      title: 'Partially filled',
      text: `${count(filled)} of ${count(order.shares ?? 0)} shares so far. The rest stays open.`
    };
  if (isLive(order))
    return {
      title: 'Order received',
      text:
        order.type === 'market'
          ? 'Looking for the best price.'
          : 'Your order is open and waits for your price.'
    };
  if (order.state === 'rejected')
    return { title: 'Order rejected', text: order.note ?? 'The market did not accept this order.' };
  return {
    title: order.state === 'expired' ? 'Order expired' : 'Order canceled',
    text: order.note ?? (filled ? `${count(filled)} shares were filled before.` : 'Nothing was filled.')
  };
}

/* -------------------------------------------------------- phone --------------------------------------------------- */

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];

export function OrderScreen({
  quote,
  own,
  side
}: {
  quote: Quote;
  own: Brokerage;
  side: Side;
}): React.JSX.Element {
  const { back } = useNav();
  const draft = useDraft(quote, own, side);
  const { form, set, ticket } = draft;
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [choosing, setChoosing] = useState(false);
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const [placed, setPlaced] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: number; by: number } | null>(null);
  const { navigate } = useNav();
  const review = (): void => {
    const verdict = check(ticket);
    if (verdict.ok) setStep('review');
    else setProblem(verdict);
  };
  const submit = (): void => {
    setDrag(null);
    const result = place(ticket);
    if (result.ok) setPlaced(result.order.id);
    else {
      setProblem(result);
      setStep('edit');
    }
  };
  const press = (key: string): void => {
    const now = form.amount;
    if (key === 'back') return set({ amount: now.slice(0, -1) });
    if (key === '.' && now.includes('.')) return;
    const next = key === '.' && !now ? '0.' : now === '0' && key !== '.' ? key : now + key;
    if (
      (next.split('.')[1] ?? '').length > (form.unit === 'dollars' ? 2 : 6) ||
      next.replace('.', '').length > 11
    )
      return;
    set({ amount: next });
  };
  if (placed)
    return (
      <div className='h-full'>
        <Receipt id={placed} onDone={() => navigate(`/stocks/${quote.symbol}`, { replace: true })} />
      </div>
    );
  const [whole, part] = form.amount.split('.');
  const shown = `${form.unit === 'dollars' ? '$' : ''}${Number(whole || 0).toLocaleString('en-US')}${part !== undefined ? `.${part}` : ''}`;
  if (step === 'review')
    return (
      <div
        className='flex h-full touch-none flex-col px-6 pt-3 pb-8'
        onPointerDown={(e) => setDrag({ from: e.clientY, by: 0 })}
        onPointerMove={(e) => drag && setDrag({ ...drag, by: Math.max(0, drag.from - e.clientY) })}
        onPointerUp={() => (drag && drag.by > 90 ? submit() : setDrag(null))}
      >
        <div
          style={{ transform: `translateY(${-(drag?.by ?? 0) * 0.6}px)` }}
          className='flex flex-1 flex-col'
        >
          <button
            type='button'
            aria-label='Back'
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setStep('edit')}
            className='-ml-2 grid size-10 place-items-center'
          >
            <ArrowLeft size={22} />
          </button>
          <h1 className='pt-5 pb-8 text-[28px] leading-9'>{orderTitle(ticket)}</h1>
          <div className='space-y-4 border-y border-(--rh-line) py-5'>
            <Line
              label={ticket.cents !== undefined ? 'Amount' : 'Shares'}
              value={ticket.cents !== undefined ? usd(ticket.cents) : count(ticket.shares!)}
            />
            {ticket.limit ? <Line label='Limit price' value={dollars(ticket.limit)} /> : null}
            {ticket.stop ? <Line label='Stop price' value={dollars(ticket.stop)} /> : null}
            {ticket.type === 'market' && <Line label='Market price' value={dollars(quote.price)} />}
            <Line label='Commission' value='$0.00' />
            <Line strong label={draft.estimate.label} value={draft.estimate.value} />
          </div>
          <div className='pt-5 text-[13px] leading-5 text-(--rh-muted)'>
            <Summary ticket={ticket} quote={quote} open={draft.open} />
          </div>
        </div>
        <button
          type='button'
          onClick={submit}
          className='flex flex-col items-center gap-1 pt-4 text-[15px] font-bold text-(--rh-accent)'
        >
          <ChevronUp size={24} className='animate-bounce' />
          Swipe up to submit
        </button>
      </div>
    );
  return (
    <div className='flex h-full flex-col'>
      <header className='flex h-14 shrink-0 items-center justify-between px-3'>
        <button type='button' aria-label='Close' onClick={back} className='grid size-10 place-items-center'>
          <X size={23} />
        </button>
        <button
          type='button'
          onClick={() => setChoosing(true)}
          className='flex h-9 items-center gap-1.5 rounded-full bg-(--rh-soft) px-4 text-[13px] font-bold'
        >
          {form.type === 'market'
            ? form.unit === 'dollars'
              ? 'Dollars'
              : 'Shares'
            : TYPES.find((t) => t.id === form.type)!.name(side)}{' '}
          <ChevronDown size={15} />
        </button>
      </header>
      <div className='flex min-h-0 flex-1 flex-col overflow-y-auto px-6'>
        <h1 className='text-[15px] font-medium'>
          {side === 'buy' ? 'Buy' : 'Sell'} {quote.symbol}
        </h1>
        <p className='text-[13px] leading-5 text-(--rh-muted)'>{dollars(quote.price)} per share</p>
        <div className='flex flex-1 flex-col items-center justify-center py-4'>
          <output
            className={cn(
              'text-center leading-none font-normal tracking-[-2px] tabular-nums',
              shown.length > 9 ? 'text-[44px]' : 'text-[60px]',
              form.amount ? 'text-(--rh-accent)' : 'text-(--rh-muted)'
            )}
          >
            {shown}
          </output>
          <p className='mt-4 text-[13px] text-(--rh-muted)'>
            {form.unit === 'dollars' ? `≈ ${draft.estimate.value} shares` : `≈ ${draft.estimate.value}`}
          </p>
        </div>
        {form.type !== 'market' && (
          <div className='space-y-3 border-t border-(--rh-line) py-4'>
            <ExtraFields draft={draft} quote={quote} />
          </div>
        )}
      </div>
      <button
        type='button'
        disabled={side === 'buy'}
        onClick={() => set({ unit: 'shares', amount: String(draft.sharesHeld) })}
        className='py-3 text-center text-[13px]'
      >
        {draft.available}
        {side === 'sell' && <b className='ml-2 text-(--rh-accent)'>Sell all</b>}
      </button>
      <div className='px-6'>
        <Pill className='h-12 w-full text-[15px]' disabled={!number(form.amount)} onClick={review}>
          Review
        </Pill>
      </div>
      <div className='grid grid-cols-3 px-4 pt-2 pb-4 text-[24px]'>
        {KEYS.map((key) => (
          <button
            key={key}
            type='button'
            aria-label={key === 'back' ? 'Delete' : key}
            onClick={() => press(key)}
            className='grid h-[54px] place-items-center rounded-full active:bg-(--rh-soft)'
          >
            {key === 'back' ? <Delete size={24} /> : key}
          </button>
        ))}
      </div>
      <Sheet open={choosing} onClose={() => setChoosing(false)} label='Order type'>
        <h2 className='pb-3 text-[20px]'>Order type</h2>
        {(
          [
            { unit: 'dollars', type: 'market', title: `${side === 'buy' ? 'Buy' : 'Sell'} in dollars` },
            { unit: 'shares', type: 'market', title: `${side === 'buy' ? 'Buy' : 'Sell'} in shares` }
          ] as const
        ).map((o) => (
          <TypeRow
            key={o.unit}
            title={o.title}
            text={TYPES[0].about(side)}
            chosen={form.type === 'market' && form.unit === o.unit}
            onChoose={() => {
              set({ type: o.type, unit: o.unit });
              setChoosing(false);
            }}
          />
        ))}
        {TYPES.slice(1).map((t) => (
          <TypeRow
            key={t.id}
            title={t.name(side)}
            text={t.about(side)}
            chosen={form.type === t.id}
            onChoose={() => {
              set({ type: t.id });
              setChoosing(false);
            }}
          />
        ))}
      </Sheet>
      <Sheet open={!!problem} onClose={() => setProblem(null)} label={problem?.title ?? ''}>
        <h2 className='text-[22px] leading-8'>{problem?.title}</h2>
        <p className='mt-2 mb-7 text-[14px] leading-6 text-(--rh-muted)'>{problem?.message}</p>
        {problem?.title === 'Not Enough Buying Power' && (
          <Pill className='mb-3 w-full' onClick={() => navigate('/transfer/deposit')}>
            Deposit funds
          </Pill>
        )}
        <Pill tone='plain' className='w-full' onClick={() => setProblem(null)}>
          Dismiss
        </Pill>
      </Sheet>
    </div>
  );
}

const TypeRow = ({
  title,
  text,
  chosen,
  onChoose
}: {
  title: string;
  text: string;
  chosen: boolean;
  onChoose: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onChoose}
    className='flex w-full items-center gap-4 border-b border-(--rh-line) py-4 text-left'
  >
    <span className='flex-1'>
      <span className='block text-[15px] font-medium'>{title}</span>
      <span className='block text-[12px] leading-[18px] text-(--rh-muted)'>{text}</span>
    </span>
    {chosen && <Check size={18} className='text-(--rh-accent)' />}
  </button>
);
