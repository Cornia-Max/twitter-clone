import { useState } from 'react';
import cn from 'clsx';
import { CircleCheck, Lock, ShoppingCart, Trash2 } from 'lucide-react';
import { useAccount } from '@/world/accounts';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { names } from '../../../engine/names';
import { placeOrder } from '../engine/order';
import { changeItem, feeOf, namecheap, priceFor, removeFromCart, SERVICE, totals } from '../engine/state';
import { Button, focus, Notice, PANEL, payLook, Select, Switch } from '../kit';
import { productsTotal, useProducts } from '../products/cart';
import { ProductLine, Welcome } from '../products/lines';
import type { PaySource } from '@/contracts/money';
import type { CartItem } from '../engine/state';
import type { Go } from './frame';

function Line({ item }: { item: CartItem }): React.JSX.Element {
  const options = Array.from({ length: 10 }, (_, i) => i + 1).filter(
    (n) => n >= item.minYears && n % item.minYears === 0
  );
  return (
    <li className='border-b border-(--hair) py-5'>
      <div className='flex flex-wrap items-center gap-x-5 gap-y-3'>
        <div className='min-w-0 flex-1 basis-52'>
          <p className='text-[13px] text-(--muted)'>
            {item.market ? `Domain for sale at ${item.market}` : 'Domain Registration'}
          </p>
          <p className='text-lg font-bold break-all text-(--strong)'>{item.name}</p>
        </div>
        {!item.market && (
          <Select
            aria-label={`Years for ${item.name}`}
            value={item.years}
            onChange={(event) => changeItem(item.name, { years: Number(event.target.value) })}
          >
            {options.map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'year' : 'years'}
              </option>
            ))}
          </Select>
        )}
        <span className='w-20 text-right font-bold text-(--strong) tabular-nums'>{usd(priceFor(item))}</span>
        <button
          type='button'
          aria-label={`Remove ${item.name}`}
          onClick={() => removeFromCart(item.name)}
          className={cn(focus, 'rounded p-1 text-(--faint) hover:text-(--red)')}
        >
          <Trash2 size={18} />
        </button>
      </div>
      <div className='mt-4 grid gap-3 text-sm text-(--muted)'>
        <span className='flex items-center gap-3'>
          <Switch
            label={`Auto-renew ${item.name}`}
            on={item.autoRenew}
            onChange={(autoRenew) => changeItem(item.name, { autoRenew })}
          />
          Auto-renew at {usd(item.renewalCents)}/yr
        </span>
        <span className='flex items-center gap-3'>
          <Switch
            label={`Privacy for ${item.name}`}
            on={item.privacy}
            onChange={(privacy) => changeItem(item.name, { privacy })}
          />
          Domain Privacy <b className='text-(--green)'>FREE</b>
        </span>
        {feeOf(item) > 0 && <span>ICANN fee: {usd(feeOf(item))}</span>}
        {item.market && <span>The domain is in your account within a day.</span>}
      </div>
    </li>
  );
}

function Sum({ children }: { children?: React.ReactNode }): React.JSX.Element {
  const cart = namecheap.use((s) => s.cart);
  const more = productsTotal(useProducts());
  const { subtotal, fee, total } = totals(cart);
  return (
    <aside className='h-fit rounded bg-(--panel) p-6'>
      <dl className='space-y-2 text-sm'>
        <div className='flex justify-between'>
          <dt>Subtotal</dt>
          <dd className='tabular-nums'>{usd(subtotal + more)}</dd>
        </div>
        {fee > 0 && (
          <div className='flex justify-between'>
            <dt>ICANN fees</dt>
            <dd className='tabular-nums'>{usd(fee)}</dd>
          </div>
        )}
        <div className='flex justify-between border-t border-(--line) pt-3 text-lg font-bold text-(--strong)'>
          <dt>Total</dt>
          <dd className='tabular-nums'>{usd(total + more)}</dd>
        </div>
      </dl>
      {children}
    </aside>
  );
}

function EmptyCart({ go }: { go: Go }): React.JSX.Element {
  return (
    <div className='px-6 py-20 text-center'>
      <ShoppingCart size={48} strokeWidth={1.2} className='mx-auto text-(--faint)' />
      <h1 className='mt-5 text-2xl font-light text-(--muted)'>Your cart is empty</h1>
      <Button look='orange' className='mt-6' onClick={() => go('/')}>
        Find a domain
      </Button>
    </div>
  );
}

export function Cart({ go }: { go: Go }): React.JSX.Element {
  const cart = namecheap.use((s) => s.cart);
  const extras = useProducts();
  if (!cart.length && !extras.length) return <EmptyCart go={go} />;
  return (
    <div className='mx-auto max-w-5xl px-4 py-8'>
      <h1 className='text-3xl font-light text-(--muted)'>Shopping Cart</h1>
      <div className='mt-6 grid grid-cols-[minmax(0,1fr)] gap-8 @3xl:grid-cols-[minmax(0,1fr)_300px]'>
        <ul className='border-t-2 border-(--teal)'>
          {cart.map((item) => (
            <Line key={item.name} item={item} />
          ))}
          {extras.map((item) => (
            <ProductLine key={item.id} item={item} />
          ))}
        </ul>
        <Sum>
          <Button look='orange' className='mt-5 h-11 w-full' onClick={() => go('/cart/checkout/')}>
            Confirm order
          </Button>
        </Sum>
      </div>
    </div>
  );
}

const STEPS = ['Account', 'Payment', 'Order'] as const;

export function Steps({ at }: { at: number }): React.JSX.Element {
  return (
    <ol className='mb-8 flex justify-center gap-6 border-b border-(--hair) pb-5 text-sm'>
      {STEPS.map((step, i) => (
        <li
          key={step}
          className={cn('flex items-center gap-2', i <= at ? 'font-bold text-(--strong)' : 'text-(--faint)')}
        >
          <span
            className={cn(
              'grid size-6 place-items-center rounded-full text-xs font-bold text-white',
              i <= at ? 'bg-(--teal)' : 'bg-[#d0d0d0]'
            )}
          >
            {i + 1}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}

export function Checkout({ go }: { go: Go }): React.JSX.Element {
  const cart = namecheap.use((s) => s.cart);
  const extras = useProducts();
  const account = useAccount(SERVICE);
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!cart.length && !extras.length && !busy) return <EmptyCart go={go} />;
  const total = totals(cart).total + productsTotal(extras);
  const pay = async (): Promise<void> => {
    if (!source) return;
    setBusy(true);
    setError(null);
    try {
      const order = await placeOrder(source);
      go(`/cart/confirmation/?order=${order.id}`, { replace: true });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The order could not be placed.');
      setBusy(false);
    }
  };
  return (
    <div className='mx-auto max-w-5xl px-4 py-8'>
      <Steps at={1} />
      <div className='grid grid-cols-[minmax(0,1fr)] gap-8 @3xl:grid-cols-[minmax(0,1fr)_300px]'>
        <div>
          <h1 className='text-2xl font-light text-(--muted)'>Payment</h1>
          <p className='mt-1 mb-5 text-sm text-(--muted)'>Signed in as {account?.email}</p>
          <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
          <p className='mt-3 flex items-center gap-2 text-[13px] text-(--muted)'>
            <Lock size={14} /> This method is also used for auto-renewals.
          </p>
          {error && (
            <div className='mt-5'>
              <Notice kind='error'>{error}</Notice>
            </div>
          )}
        </div>
        <Sum>
          <ul className='mt-4 space-y-1 border-t border-(--line) pt-4 text-[13px] text-(--muted)'>
            {cart.map((item) => (
              <li key={item.name} className='flex justify-between gap-3'>
                <span className='truncate'>{item.name}</span>
                <span className='shrink-0'>
                  {item.market ? 'one time' : `${item.years} ${item.years === 1 ? 'year' : 'years'}`}
                </span>
              </li>
            ))}
            {extras.map((item) => (
              <li key={item.id} className='flex justify-between gap-3'>
                <span className='truncate'>{item.title}</span>
                <span className='shrink-0'>{item.period}</span>
              </li>
            ))}
          </ul>
          <Button
            look='orange'
            className='mt-5 h-11 w-full'
            busy={busy}
            disabled={!source}
            onClick={() => void pay()}
          >
            Pay {usd(total)}
          </Button>
          <Button className='mt-2 h-10 w-full' disabled={busy} onClick={() => go('/shoppingcart/')}>
            Back to cart
          </Button>
        </Sum>
      </div>
    </div>
  );
}

export function Confirmation({ id, go }: { id: string; go: Go }): React.JSX.Element {
  const { order } = namecheap.use((s) => ({ order: s.orders.find((o) => o.id === id) }));
  const { moves } = names.use((s) => ({ moves: s.moves }));
  if (!order) return <EmptyCart go={go} />;
  const bought = order.lines.filter(
    ({ failed, name }) => !failed && !name.includes(' ') && !Object.values(moves).some((m) => m.name === name)
  );
  return (
    <div className='mx-auto max-w-3xl px-4 py-8'>
      <Steps at={2} />
      <div className='text-center'>
        <CircleCheck size={52} strokeWidth={1.4} className='mx-auto text-(--teal)' />
        <h1 className='mt-4 text-3xl font-light text-(--muted)'>Thank you for your purchase!</h1>
        <p className='mt-2 text-(--muted)'>Order {order.id}. A summary is in your inbox.</p>
      </div>
      <table className='mt-8 w-full border-y-2 border-(--teal) text-sm'>
        <tbody>
          {order.lines.map((line) => (
            <tr key={line.name} className='border-b border-(--hair)'>
              <td className='py-4'>
                <b className='block text-base break-all text-(--strong)'>{line.name}</b>
                {line.text}
                {line.failed && <span className='block text-(--red)'>{line.failed} We paid this back.</span>}
              </td>
              <td className='py-4 text-right tabular-nums'>{usd(line.cents)}</td>
            </tr>
          ))}
          {order.feeCents > 0 && (
            <tr className='border-b border-(--hair)'>
              <td className='py-3'>ICANN fees</td>
              <td className='py-3 text-right tabular-nums'>{usd(order.feeCents)}</td>
            </tr>
          )}
          <tr className='font-bold text-(--strong)'>
            <td className='py-3'>Total</td>
            <td className='py-3 text-right tabular-nums'>{usd(order.totalCents - order.refundedCents)}</td>
          </tr>
        </tbody>
      </table>
      <Welcome orderId={order.id} go={go} />
      <div className='mt-8 flex flex-wrap justify-center gap-3'>
        {bought.length > 0 && (
          <Button
            look='orange'
            className='h-11'
            onClick={() => go(`${PANEL}/Domains/DomainControlPanel/${bought[0].name}/advancedns`)}
          >
            Manage {bought[0].name}
          </Button>
        )}
        <Button className='h-11' onClick={() => go(`${PANEL}/domains/list/`)}>
          Domain list
        </Button>
      </div>
    </div>
  );
}
