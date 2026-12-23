/** Plans, checkout and subscriptions through Stripe. */

export const PLANS = String.raw`import file from './plans.json';

export type Price = { key: string; amount: number; interval: 'month' | 'year' | 'once'; trialDays?: number };
export type Plan = {
  key: string; name: string; description: string; features: string[]; prices: Price[]; highlighted?: boolean;
  /** A thing that is sent to somebody, and to which countries. */
  ships?: boolean; shipsTo?: string[];
};

export const plans = file.plans as Plan[];

export const planOf = (priceKey: string) => plans.find(({ prices }) => prices.some(({ key }) => key === priceKey));
export const priceOf = (priceKey: string) => plans.flatMap(({ prices }) => prices).find(({ key }) => key === priceKey);

/** 1900 to '$19' */
export const money = (cents: number) =>
  '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0 });
`;

export const STRIPE = String.raw`import { same, sign } from './crypto';
import { planOf, priceOf } from './plans';

type Fields = Record<string, string | number | boolean | undefined>;

/** One request to Stripe. Everything about cards stays there. */
export async function stripe<T = any>(method: 'GET' | 'POST', path: string, fields: Fields = {}): Promise<T> {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('Payments are not connected yet. STRIPE_SECRET_KEY is missing.');
  const form = new URLSearchParams();
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) form.set(name, String(value));
  const query = method === 'GET' && String(form) ? '?' + form : '';
  const response = await fetch('https://api.stripe.com/v1/' + path + query, {
    method,
    headers: {
      authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: method === 'POST' ? String(form) : undefined
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error?.message ?? 'Stripe did not answer.');
  return answer;
}

/** The price at Stripe: from the environment, or found by its name there, or made once. */
export async function stripePrice(key: string): Promise<string> {
  const known = process.env['STRIPE_PRICE_' + key.toUpperCase().replace(/[^A-Z0-9]+/g, '_')];
  if (known) return known;
  const price = priceOf(key);
  if (!price) throw new Error('There is no such plan.');
  const found = await stripe('GET', 'prices', { 'lookup_keys[0]': key, active: true });
  const same_ = found.data.find((one: { unit_amount: number }) => one.unit_amount === price.amount);
  if (same_) return same_.id;
  const made = await stripe('POST', 'prices', {
    currency: 'usd',
    unit_amount: price.amount,
    'recurring[interval]': price.interval === 'once' ? undefined : price.interval,
    'product_data[name]': planOf(key)!.name,
    lookup_key: key
  });
  return made.id;
}

/** Whether a message really comes from Stripe: signed with our secret, not older than five minutes. */
export function isFromStripe(body: string, header: string | null): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const time = /t=(\d+)/.exec(header ?? '')?.[1];
  const signature = /v1=([0-9a-f]+)/.exec(header ?? '')?.[1];
  if (!secret || !time || !signature) return false;
  return Math.abs(Date.now() / 1000 - Number(time)) < 300 && same(sign(secret, time + '.' + body), signature);
}
`;

export const billingRoute = (shop: boolean): string => String.raw`import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { one, query } from '@/lib/db';
import { planOf, priceOf } from '@/lib/plans';
import { isFromStripe, stripe, stripePrice } from '@/lib/stripe';
${shop ? "import { placeOrder } from '@/lib/shop';\n" : ''}
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const actionOf = (request: Request) => new URL(request.url).pathname.split('/').pop();
const problem = (error: unknown) => {
  console.error(error);
  return no(error instanceof Error && /not connected/.test(error.message) ? error.message : 'The payment service did not answer. Please try again.', 503);
};

type Row = { id: string; user_id: string; plan: string; price: string; status: string; customer: string | null; ends_at: number | null };

const activeOf = (userId: string) =>
  one<Row>("SELECT * FROM subscriptions WHERE user_id = ? AND status IN ('active', 'trialing', 'past_due', 'paid') ORDER BY updated_at DESC", [userId]);

async function keep(row: Omit<Row, 'ends_at'> & { ends_at?: number | null }) {
  await query(
    'INSERT INTO subscriptions (id, user_id, plan, price, status, customer, ends_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, plan = excluded.plan, price = excluded.price, ends_at = excluded.ends_at, updated_at = excluded.updated_at',
    [row.id, row.user_id, row.plan, row.price, row.status, row.customer, row.ends_at ?? null, Date.now()]
  );
}

/** A finished checkout: the plan of this user changes. Safe to run twice. */
async function finished(session: any) {
  const { user_id: userId, price } = session.metadata ?? {};
  if (!userId || !price || session.status !== 'complete') return;
  await keep({
    id: session.subscription ?? session.id,
    user_id: userId,
    plan: planOf(price)?.key ?? price,
    price,
    status: session.subscription ? 'active' : 'paid',
    customer: session.customer
  });
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return no('Please sign in first.', 401);
    const session = new URL(request.url).searchParams.get('session_id');
    if (session) {
      const found = await stripe('GET', 'checkout/sessions/' + encodeURIComponent(session));
      if (found.metadata?.user_id === user.id) await finished(found);
    }
    const active = await activeOf(user.id);
    const invoices = active?.customer
      ? await stripe('GET', 'invoices', { customer: active.customer, limit: 12 }).then(
          ({ data }) => data,
          () => []
        )
      : [];
    return NextResponse.json({
      plan: active?.plan ?? null,
      price: active?.price ?? null,
      status: active?.status ?? null,
      endsAt: active?.ends_at ?? null,
      invoices: invoices.map((one: any) => ({
        id: one.id,
        number: one.number,
        amount: one.amount_paid || one.total,
        status: one.status,
        at: one.created * 1000,
        url: one.hosted_invoice_url
      }))
    });
  } catch (error) {
    return problem(error);
  }
}

export async function POST(request: Request) {
  const action = actionOf(request);
  try {
    if (action === 'webhook') {
      const body = await request.text();
      if (!isFromStripe(body, request.headers.get('stripe-signature'))) return no('Wrong signature', 400);
      const { type, data } = JSON.parse(body);
      if (type === 'checkout.session.completed') ${shop ? '{\n        await finished(data.object);\n        await placeOrder(data.object, new URL(request.url).origin);\n      }' : 'await finished(data.object);'}
      if (type === 'customer.subscription.updated' || type === 'customer.subscription.deleted')
        await query('UPDATE subscriptions SET status = ?, ends_at = ?, updated_at = ? WHERE id = ?', [
          data.object.status,
          data.object.cancel_at_period_end ? (data.object.cancel_at ?? data.object.items?.data[0]?.current_period_end ?? 0) * 1000 : null,
          Date.now(),
          data.object.id
        ]);
      return NextResponse.json({ received: true });
    }

    const user = await currentUser(request);
    if (!user) return no('Please sign in first.', 401);
    const active = await activeOf(user.id);

    if (action === 'checkout') {
      const { price: key } = await request.json();
      const price = priceOf(String(key));
      if (!price) return no('There is no such plan.');
      if (active?.price === key && price.interval !== 'once') return no('You already have this plan.');
      if (active?.id.startsWith('sub_') && price.interval !== 'once') {
        // Another plan for somebody who pays already: the running subscription changes, nobody pays twice.
        const running = await stripe('GET', 'subscriptions/' + active.id);
        await stripe('POST', 'subscriptions/' + active.id, {
          'items[0][id]': running.items.data[0].id,
          'items[0][price]': await stripePrice(key),
          cancel_at_period_end: false
        });
        await keep({ ...active, plan: planOf(key)!.key, price: key, status: 'active', ends_at: null });
        return NextResponse.json({ url: '/account' });
      }
      const { origin } = new URL(request.url);
      const session = await stripe('POST', 'checkout/sessions', {
        mode: price.interval === 'once' ? 'payment' : 'subscription',
        'line_items[0][price]': await stripePrice(key),
        'line_items[0][quantity]': 1,
        customer: active?.customer ?? undefined,
        customer_email: active?.customer ? undefined : user.email,
        client_reference_id: user.id,
        'subscription_data[trial_period_days]': price.trialDays && !active ? price.trialDays : undefined,
        'metadata[user_id]': user.id,
        'metadata[price]': key,
        success_url: origin + '/account?session_id={CHECKOUT_SESSION_ID}',
        cancel_url: origin + '/pricing'
      });
      return NextResponse.json({ url: session.url });
    }

    if (!active) return no('There is no plan to change.');
    if (action === 'cancel' || action === 'resume') {
      const sub = await stripe('POST', 'subscriptions/' + active.id, { cancel_at_period_end: action === 'cancel' });
      const end = sub.cancel_at ?? sub.items?.data[0]?.current_period_end ?? sub.current_period_end;
      await keep({ ...active, ends_at: action === 'cancel' && end ? end * 1000 : null });
      return NextResponse.json({ ok: true });
    }
    return no('Not found', 404);
  } catch (error) {
    return problem(error);
  }
}
`;

export const USE_BILLING = String.raw`'use client';

import { useCallback, useEffect, useState } from 'react';

export type Invoice = { id: string; number: string; amount: number; status: string; at: number; url: string };
export type Billing = {
  plan: string | null;
  price: string | null;
  status: string | null;
  endsAt: number | null;
  invoices: Invoice[];
};

/** The plan of whoever is signed in. After a payment the page comes back with ?session_id and the new plan is there at once. */
export function useBilling() {
  const [billing, setBilling] = useState<Billing | null>(null);
  const load = useCallback(async () => {
    const session = new URLSearchParams(window.location.search).get('session_id');
    const response = await fetch('/api/billing/status' + (session ? '?session_id=' + encodeURIComponent(session) : ''));
    if (response.ok) setBilling(await response.json());
  }, []);
  useEffect(() => void load(), [load]);
  return { billing, reload: load };
}

async function post(action: string, body: Record<string, string> = {}): Promise<{ url?: string; error?: string }> {
  const response = await fetch('/api/billing/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }).catch(() => null);
  if (response?.status === 401)
    return { url: '/sign-up?next=' + encodeURIComponent('/pricing' + (body.price ? '?buy=' + body.price : '')) };
  return (await response?.json().catch(() => null)) ?? { error: 'No answer. Check your connection and try again.' };
}

/** Goes to the payment page, or to sign-up first. Gives back what went wrong. */
export async function checkout(price: string): Promise<string | null> {
  const { url, error } = await post('checkout', { price });
  if (url) window.location.href = url;
  return error ?? null;
}
export const cancelPlan = async () => (await post('cancel')).error ?? null;
export const resumePlan = async () => (await post('resume')).error ?? null;
`;

export const PLAN_BUTTON = String.raw`'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { checkout } from '@/lib/use-billing';

/** Buys a plan: <PlanButton price="pro_monthly">Get Pro</PlanButton> */
export function PlanButton({ price, className, children }: { price: string; className?: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        disabled={busy}
        className={className ?? 'h-12 w-full rounded-lg bg-primary px-5 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60'}
        onClick={async () => {
          setBusy(true);
          setError(await checkout(price));
          setBusy(false);
        }}
      >
        {busy ? 'One moment…' : children}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
    </>
  );
}
`;

export const PRICING_TABLE = String.raw`'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { PlanButton } from '@/components/plan-button';
import { money, plans as all } from '@/lib/plans';
import { checkout } from '@/lib/use-billing';
import { useUser } from '@/lib/use-user';

/** Every plan of lib/plans.json with its button. Put it on any page. */
export function PricingTable() {
  const [yearly, setYearly] = useState(false);
  const { user } = useUser();
  // Things that are sent have their own buttons.
  const plans = all.filter(({ ships }) => !ships);
  const both = plans.some(({ prices }) => prices.some((p) => p.interval === 'year') && prices.some((p) => p.interval === 'month'));

  // Chose a plan, had to sign up first, and is back: on to the payment.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('buy');
    if (user && wanted) void checkout(wanted);
  }, [user]);

  return (
    <div>
      {both && (
        <div role="group" aria-label="Billing period" className="mx-auto mb-8 flex w-fit rounded-full border border-border p-1 text-sm font-medium">
          {[false, true].map((year) => (
            <button
              key={String(year)}
              aria-pressed={yearly === year}
              onClick={() => setYearly(year)}
              className={'h-10 rounded-full px-5 ' + (yearly === year ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}
            >
              {year ? 'Yearly' : 'Monthly'}
            </button>
          ))}
        </div>
      )}
      <div className={'mx-auto grid gap-6 ' + (plans.length > 2 ? 'max-w-6xl md:grid-cols-3' : plans.length === 2 ? 'max-w-4xl md:grid-cols-2' : 'max-w-md')}>
        {plans.map((plan) => {
          const price = plan.prices.find((p) => p.interval === (yearly ? 'year' : 'month')) ?? plan.prices[0];
          return (
            <section
              key={plan.key}
              className={'flex flex-col rounded-2xl border bg-card p-7 ' + (plan.highlighted ? 'border-primary ring-1 ring-primary' : 'border-border')}
            >
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
              <p className="mt-6 flex items-baseline gap-1.5">
                <span className="font-display text-5xl font-semibold tracking-tight">{price ? money(price.amount) : '$0'}</span>
                <span className="text-muted-foreground">
                  {!price ? '' : price.interval === 'once' ? 'once' : 'a ' + price.interval}
                </span>
              </p>
              {!!price?.trialDays && <p className="mt-2 text-sm font-medium">{price.trialDays} days free first</p>}
              <ul className="mt-6 mb-8 grid gap-3 text-sm">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" /> {feature}
                  </li>
                ))}
              </ul>
              <div className="mt-auto">
                {price ? (
                  <PlanButton price={price.key}>Get {plan.name}</PlanButton>
                ) : (
                  <Link href={user ? '/account' : '/sign-up'} className="flex h-12 items-center justify-center rounded-lg border border-border px-5 font-medium">
                    Start for free
                  </Link>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
`;

export const PRICING_PAGE = String.raw`import { PricingTable } from '@/components/pricing-table';

export const metadata = { title: 'Pricing' };

export default function PricingPage() {
  return (
    <main className="px-5 py-16 sm:py-24">
      <div className="mx-auto mb-12 max-w-2xl text-center">
        <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">Simple pricing</h1>
        <p className="mt-4 text-lg text-muted-foreground">Cancel any time from your account.</p>
      </div>
      <PricingTable />
    </main>
  );
}
`;

export const BILLING_PANEL = String.raw`'use client';

import { useState } from 'react';
import Link from 'next/link';
import { money, planOf, plans, priceOf } from '@/lib/plans';
import { cancelPlan, resumePlan, useBilling } from '@/lib/use-billing';

const day = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/** The plan of whoever is signed in, and what they paid. */
export function BillingPanel() {
  const { billing, reload } = useBilling();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = async (run: () => Promise<string | null>) => {
    setBusy(true);
    setError(await run());
    await reload();
    setBusy(false);
  };
  const plan = billing?.price ? planOf(billing.price) : undefined;
  const price = billing?.price ? priceOf(billing.price) : undefined;
  const free = plans.find(({ prices }) => !prices.length);
  /** Whether there is anything to subscribe to at all. */
  const rest = plans.some(({ prices }) => prices.some(({ interval }) => interval !== 'once'));
  return (
    <section className="rounded-xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">{price?.interval === 'once' ? 'What you bought' : 'Your plan'}</h2>
          <p className="mt-2 font-display text-3xl font-semibold tracking-tight">
            {billing ? (plan?.name ?? free?.name ?? 'No plan yet') : '…'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {price
              ? money(price.amount) + (price.interval === 'once' ? ', paid once' : ' a ' + price.interval)
              : billing && 'Nothing to pay.'}
            {billing?.endsAt ? ' Ends on ' + day(billing.endsAt) + '.' : ''}
            {billing?.status === 'past_due' ? ' The last payment failed.' : ''}
          </p>
        </div>
        <div className="flex gap-3">
          {(price?.interval !== 'once' || rest) && <Link href="/pricing" className="flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
            {price?.interval === 'once' ? 'See plans' : plan ? 'Change plan' : 'See plans'}
          </Link>}
          {price && price.interval !== 'once' && (
            <button
              disabled={busy}
              onClick={() => void change(billing?.endsAt ? resumePlan : cancelPlan)}
              className="h-11 rounded-lg border border-border px-4 text-sm font-medium disabled:opacity-60"
            >
              {billing?.endsAt ? 'Keep the plan' : 'Cancel'}
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-red-500">{error}</p>}
      {!!billing?.invoices.length && (
        <div className="mt-6 border-t border-border pt-4">
          <h3 className="text-sm font-medium">Invoices</h3>
          <ul className="mt-2 divide-y divide-border text-sm">
            {billing.invoices.map((invoice) => (
              <li key={invoice.id} className="flex items-center justify-between gap-3 py-3">
                <span>{day(invoice.at)}</span>
                <span className="text-muted-foreground">{money(invoice.amount)}</span>
                <a href={invoice.url} className="font-medium underline underline-offset-4">View</a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
`;
