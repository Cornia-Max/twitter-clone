/** Things that are sent to somebody: bought without an account, with an order, an address and a list for the owner. */

export const SHOP = String.raw`import { newId, one, query } from './db';
import { sendMail } from './mail';
import { ownerEmail } from './owner';
import { money, planOf, priceOf } from './plans';
import { site } from './site';

export type Order = {
  id: string; number: number; product: string; amount: number; quantity: number; name: string; email: string;
  address: string; status: string; created_at: number; sent_at: number | null;
};

/** Where parcels go when lib/plans.json does not name countries with "shipsTo". */
export const COUNTRIES = ['US', 'CA', 'GB', 'IE', 'DE', 'FR', 'NL', 'BE', 'ES', 'PT', 'IT', 'AT', 'CH', 'SE', 'DK', 'NO', 'FI', 'PL', 'AU', 'NZ', 'JP', 'JM', 'BB', 'TT', 'BR', 'MX', 'IN', 'ZA'];

const place = ({ city, state, postal_code: zip, country }: any) =>
  ['US', 'CA', 'AU'].includes(country) ? city + ', ' + [state, zip].filter(Boolean).join(' ') : country === 'GB' ? [city, zip].filter(Boolean).join('\n') : [zip, city].filter(Boolean).join(' ');
const lines = (name: string, address: any) =>
  [name, address.line1, address.line2, place(address), new Intl.DisplayNames('en', { type: 'region' }).of(address.country)]
    .filter(Boolean)
    .join('\n');

const letter = (to: string, subject: string, text: string) =>
  // An order stands, whether a letter arrives or not.
  sendMail({ to, subject, text }).catch((error) => console.error(error));

/** A paid checkout becomes an order. Stripe tells us, and so does the page after the payment: whoever comes second finds it there. */
export async function placeOrder(session: any, origin: string): Promise<Order | undefined> {
  const key = session.metadata?.order;
  if (!key || session.status !== 'complete') return undefined;
  const known = await one<Order>('SELECT * FROM orders WHERE id = ?', [session.id]);
  if (known) return known;
  const product = planOf(key);
  const price = priceOf(key);
  const quantity = Number(session.metadata.quantity ?? 1);
  const to = session.collected_information?.shipping_details;
  const name = to?.name ?? session.customer_details?.name ?? '';
  const email = session.customer_details?.email ?? '';
  const token = newId();
  await query(
    'INSERT INTO orders (id, number, product, amount, quantity, name, email, address, status, created_at, token) SELECT ?, COALESCE(MAX(number), 1000) + 1, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM orders WHERE true ON CONFLICT(id) DO NOTHING',
    [session.id, product?.name ?? key, session.amount_total ?? (price?.amount ?? 0) * quantity, quantity, name, email, to ? lines(name, to.address) : '', 'paid', Date.now(), token]
  );
  const order = await one<Order & { token: string }>('SELECT * FROM orders WHERE id = ?', [session.id]);
  if (order && order.token === token) {
    const what = (order.quantity > 1 ? order.quantity + ' x ' : '') + order.product + ', ' + money(order.amount);
    await Promise.all([
      letter(order.email, 'Your order ' + order.number + ' at ' + site.name,
        'Hi ' + order.name.split(' ')[0] + ',\n\nthank you! We have your order ' + order.number + ': ' + what + '.\n\n' +
        (order.address ? 'It goes to:\n' + order.address + '\n\nWe write again when it is on its way.\n\n' : '') + site.name),
      letter(ownerEmail, 'New order ' + order.number + ': ' + order.product,
        what + '\n' + order.email + '\n\n' + (order.address ? 'Send it to:\n' + order.address + '\n\n' : '') + 'All orders: ' + origin + '/orders')
    ]);
  }
  return order;
}

export const allOrders = () => query<Order>('SELECT id, number, product, amount, quantity, name, email, address, status, created_at, sent_at FROM orders ORDER BY created_at DESC LIMIT 500');

export async function markSent(id: string) {
  const order = await one<Order>('SELECT * FROM orders WHERE id = ?', [id]);
  if (!order || order.status === 'sent') return;
  await query("UPDATE orders SET status = 'sent', sent_at = ? WHERE id = ?", [Date.now(), id]);
  await letter(order.email, 'Your order ' + order.number + ' is on its way',
    'Hi ' + order.name.split(' ')[0] + ',\n\n' + order.product + ' was sent today to:\n' + order.address + '\n\n' + site.name);
}
`;

export const SHOP_ROUTE = String.raw`import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { ownerEmail } from '@/lib/owner';
import { planOf, priceOf } from '@/lib/plans';
import { allOrders, COUNTRIES, markSent, placeOrder } from '@/lib/shop';
import { isFromStripe, stripe, stripePrice } from '@/lib/stripe';

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const actionOf = (request: Request) => new URL(request.url).pathname.split('/').pop();
const problem = (error: unknown) => {
  console.error(error);
  return no(error instanceof Error && /not connected/.test(error.message) ? error.message : 'The shop did not answer. Please try again.', 503);
};
const isOwner = async (request: Request) => (await currentUser(request))?.email === ownerEmail;

export async function GET(request: Request) {
  try {
    const { searchParams, origin } = new URL(request.url);
    if (actionOf(request) === 'orders')
      return (await isOwner(request)) ? NextResponse.json({ orders: await allOrders() }) : no('Not found', 404);
    const id = searchParams.get('session_id');
    if (!id) return no('Not found', 404);
    const order = await placeOrder(await stripe('GET', 'checkout/sessions/' + encodeURIComponent(id)), origin);
    if (!order) return no('This order is not paid yet.', 404);
    const { number, product, quantity, amount, name, email, address, status } = order;
    return NextResponse.json({ order: { number, product, quantity, amount, name, email, address, status } });
  } catch (error) {
    return problem(error);
  }
}

export async function POST(request: Request) {
  const { origin } = new URL(request.url);
  try {
    if (actionOf(request) === 'webhook') {
      const body = await request.text();
      if (!isFromStripe(body, request.headers.get('stripe-signature'))) return no('Wrong signature', 400);
      const { type, data } = JSON.parse(body);
      if (type === 'checkout.session.completed') await placeOrder(data.object, origin);
      return NextResponse.json({ received: true });
    }
    const body = await request.json().catch(() => ({}));
    if (actionOf(request) === 'sent') {
      if (!(await isOwner(request))) return no('Not found', 404);
      await markSent(String(body.id));
      return NextResponse.json({ orders: await allOrders() });
    }
    if (actionOf(request) !== 'checkout') return no('Not found', 404);
    const key = String(body.price);
    const price = priceOf(key);
    const product = planOf(key);
    if (!price || !product) return no('This is not for sale.');
    const quantity = Math.min(20, Math.max(1, Math.round(Number(body.quantity) || 1)));
    const countries = product.shipsTo?.length ? product.shipsTo : COUNTRIES;
    const session = await stripe('POST', 'checkout/sessions', {
      mode: 'payment',
      'line_items[0][price]': await stripePrice(key),
      'line_items[0][quantity]': quantity,
      ...(product.ships && Object.fromEntries(countries.map((code, i) => ['shipping_address_collection[allowed_countries][' + i + ']', code]))),
      'metadata[order]': key,
      'metadata[quantity]': quantity,
      success_url: origin + '/thank-you?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: request.headers.get('referer') ?? origin
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    return problem(error);
  }
}
`;

export const BUY_BUTTON = String.raw`'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

/** Buys one thing of lib/plans.json, without an account: <BuyButton price="tape">Buy the tape for $14</BuyButton> */
export function BuyButton({ price, quantity = 1, className, children }: { price: string; quantity?: number; className?: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const buy = async () => {
    setBusy(true);
    const response = await fetch('/api/shop/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ price, quantity })
    }).catch(() => null);
    const answer = await response?.json().catch(() => null);
    if (answer?.url) window.location.href = answer.url;
    else setError(answer?.error ?? 'No answer. Check your connection and try again.');
    setBusy(false);
  };
  return (
    <>
      <button
        disabled={busy}
        onClick={() => void buy()}
        className={className ?? 'h-12 rounded-lg bg-primary px-6 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60'}
      >
        {busy ? 'One moment…' : children}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
    </>
  );
}
`;

export const THANKS = String.raw`'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { money } from '@/lib/plans';

type Order = { number: number; product: string; quantity: number; amount: number; name: string; email: string; address: string };

export default function ThanksPage() {
  const session = useSearchParams().get('session_id');
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return setError('There is no order here.');
    fetch('/api/shop/order?session_id=' + encodeURIComponent(session))
      .then((response) => response.json())
      .then((answer) => (answer.order ? setOrder(answer.order) : setError(answer.error)))
      .catch(() => setError('No answer. Check your connection and load the page again.'));
  }, [session]);
  return (
    <main className="mx-auto min-h-[60vh] w-full max-w-xl px-5 py-16 sm:py-24">
      {error ? (
        <p role="alert">{error}</p>
      ) : !order ? (
        <p className="text-muted-foreground">One moment, your order is being written down…</p>
      ) : (
        <>
          <h1 className="font-display text-4xl font-semibold tracking-tight">Thank you, {order.name.split(' ')[0]}</h1>
          <p className="mt-3 text-muted-foreground">Order {order.number}. We sent a confirmation to {order.email}.</p>
          <dl className="mt-8 divide-y divide-border rounded-xl border border-border bg-card text-sm">
            <div className="flex justify-between gap-4 p-5">
              <dt>{order.quantity > 1 ? order.quantity + ' x ' : ''}{order.product}</dt>
              <dd className="font-medium">{money(order.amount)}</dd>
            </div>
            {order.address && (
              <div className="p-5">
                <dt className="text-muted-foreground">Goes to</dt>
                <dd className="mt-1.5 whitespace-pre-line">{order.address}</dd>
              </div>
            )}
          </dl>
          <Link href="/" className="mt-8 inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-medium">Back to the front page</Link>
        </>
      )}
    </main>
  );
}
`;

export const ORDERS = String.raw`'use client';

import { useEffect, useState } from 'react';
import { money } from '@/lib/plans';

type Order = { id: string; number: number; product: string; quantity: number; amount: number; name: string; email: string; address: string; status: string; created_at: number };

/** What was bought and where it goes. Only the owner of the site sees it. */
export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    fetch('/api/shop/orders')
      .then(async (response) => (response.ok ? setOrders((await response.json()).orders) : setDenied(true)))
      .catch(() => setDenied(true));
  }, []);
  const send = async (id: string) => {
    setBusy(id);
    const response = await fetch('/api/shop/sent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null);
    if (response?.ok) setOrders((await response.json()).orders);
    setBusy('');
  };
  if (denied)
    return (
      <main className="mx-auto max-w-md px-5 py-32 text-center">
        <h1 className="font-display text-3xl font-semibold">This page is for the shop’s owner</h1>
        <p className="mt-3 text-muted-foreground">Sign in with the owner’s address to see the orders. The first time, open an account with it.</p>
        <a href="/sign-in?next=/orders" className="mt-6 inline-flex h-11 items-center rounded-lg bg-primary px-5 font-medium text-primary-foreground">Sign in</a>
      </main>
    );
  const open = orders?.filter(({ status }) => status !== 'sent').length ?? 0;
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-12">
      <h1 className="font-display text-3xl font-semibold tracking-tight">Orders</h1>
      <p className="mt-1 text-muted-foreground">{orders ? orders.length + ' in all, ' + open + ' to send' : 'Loading…'}</p>
      <ul className="mt-8 grid gap-4">
        {orders?.map((order) => (
          <li key={order.id} className="rounded-xl border border-border bg-card p-5 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-medium">{order.number}: {order.quantity > 1 ? order.quantity + ' x ' : ''}{order.product}</h2>
              <span>{money(order.amount)}</span>
            </div>
            <p className="mt-1 text-muted-foreground">{order.email}, {new Date(order.created_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}</p>
            {order.address && <p className="mt-3 whitespace-pre-line">{order.address}</p>}
            {order.status === 'sent' ? (
              <p className="mt-4 text-muted-foreground">Sent. The buyer got a letter.</p>
            ) : (
              <button disabled={busy === order.id} onClick={() => void send(order.id)} className="mt-4 h-11 rounded-lg bg-primary px-4 font-medium text-primary-foreground disabled:opacity-60">
                It is sent
              </button>
            )}
          </li>
        ))}
        {orders && !orders.length && <li className="rounded-xl border border-border px-5 py-10 text-center text-muted-foreground">Nobody has bought anything yet.</li>}
      </ul>
    </main>
  );
}
`;
